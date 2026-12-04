/**
 * Votación: tarjetón, códigos del canal virtual, emisión del voto y cierre de mesas.
 *
 * Patrones (sin modificar su código; aquí se les entregan colaboradores persistentes):
 *  - FACADE (ProcesoVotacionFacade): orquesta el voto. Se le inyectan:
 *      · VerificadorPadronBD  -> implementa el Target del ADAPTER (VerificadorIdentidad) sobre el padrón real;
 *      · FabricaVotacionPresencial / FabricaVotacionVirtual (ABSTRACT FACTORY) -> autenticación por canal;
 *      · RegistroParticipacionBD -> "ya votó" / "marcar como votado" en la tabla participacion;
 *      · UrnaPersistente -> deposita en los conteos y emite el comprobante anónimo.
 *    Toda la emisión ocurre en UNA transacción: depósito y participación se confirman juntos o ninguno.
 *  - FLYWEIGHT (FabricaCandidatos + Tarjeton): el tarjetón comparte una instancia por candidato.
 *  - BRIDGE (NotificacionCodigoVerificacion + CanalSMSSimulado): el código viaja por un canal SMS
 *    SIMULADO (única parte emulada: no hay proveedor de mensajería).
 */
const crypto = require('crypto');
const { HttpError } = require('../http-utils');
const { texto, enteroId, cargarEleccion, enMascara } = require('./comun');
const { esAdminDe, esJuradoDe } = require('../dominio/permisos');
const { EVENTOS, crearEvento } = require('../eventos/publicador-eventos');
const { SolicitudVoto, cadenaVoto, cadenaPedirCodigo } = require('../validacion/cadena-voto');
const { estadoDe } = require('../dominio/estados-eleccion');
const { ProcesoVotacionFacade } = require('../../Semana09_Facade/proceso-votacion-facade');
const { VerificadorIdentidad } = require('../../Semana07_Adapter/verificador-identidad');
const { FabricaVotacionPresencial } = require('../../Semana04_Abstract_Factory/canal-presencial');
const { FabricaVotacionVirtual } = require('../../Semana04_Abstract_Factory/canal-virtual');
const { FabricaCandidatos } = require('../../Semana10_Flyweight/fabrica-candidatos');
const { Tarjeton } = require('../../Semana10_Flyweight/tarjeton');
const { CanalEnvio } = require('../../Semana07_Bridge/canal-envio');
const { VOTO_BLANCO } = require('../../Semana08_Composite/mesa-votacion');
const { NotificacionCodigoVerificacion } = require('../notificacion-codigo');
const { LoggerCentralizado } = require('../../Semana03/singleton-votacion');

const VENTANA_EMISIONES_MS = 15 * 60 * 1000;
const RETENCION_SMS_MS = 60 * 60 * 1000;
const MENSAJE_OTP = 'Si el documento está habilitado para votar virtualmente en esta elección, se envió un código al teléfono registrado.';

// --- Colaboradores persistentes de los patrones -----------------------------------

/** Target del Adapter implementado sobre el padrón de la elección. */
class VerificadorPadronBD extends VerificadorIdentidad {
  constructor(bd, eleccionId) { super(); this.bd = bd; this.eleccionId = eleccionId; }
  verificar(documento) {
    const v = this.bd.prepare('SELECT id, nombre, habilitado FROM votantes WHERE eleccion_id = ? AND documento = ?').get(this.eleccionId, documento);
    return { valido: Boolean(v && v.habilitado === 1), nombreCompleto: v ? v.nombre : null };
  }
}

/** "Ya votó" y "marcar como votado" sobre la tabla participacion (sin la opción). */
class RegistroParticipacionBD {
  constructor(bd, eleccionId, { canal, mesaId, operadorId }) { Object.assign(this, { bd, eleccionId, canal, mesaId, operadorId }); }
  #votante(documento) { return this.bd.prepare('SELECT id FROM votantes WHERE eleccion_id = ? AND documento = ?').get(this.eleccionId, documento); }
  yaVoto(documento) {
    const v = this.#votante(documento);
    return Boolean(v && this.bd.prepare('SELECT 1 FROM participacion WHERE eleccion_id = ? AND votante_id = ?').get(this.eleccionId, v.id));
  }
  marcarComoVotado(documento) {
    const v = this.#votante(documento);
    this.bd.prepare('INSERT INTO participacion (eleccion_id, votante_id, canal, mesa_id, registrada_en, habilitada_por) VALUES (?, ?, ?, ?, ?, ?)')
      .run(this.eleccionId, v.id, this.canal, this.mesaId, new Date().toISOString(), this.operadorId ?? null);
  }
}

const nuevoComprobante = () => crypto.randomBytes(10).toString('base64url').toUpperCase().replace(/[^A-Z0-9]/g, 'X').match(/.{1,4}/g).join('-');

/** Urna sobre los conteos: suma 1 a (mesa, opción) y emite un comprobante sin identidad, opción ni hora. */
class UrnaPersistente {
  constructor(bd, eleccionId) { this.bd = bd; this.eleccionId = eleccionId; }
  #mesa(mesaId) {
    const m = this.bd.prepare('SELECT * FROM mesas WHERE id = ? AND eleccion_id = ?').get(mesaId, this.eleccionId);
    if (!m) throw new Error('La mesa no existe');
    return m;
  }
  depositar(clave, mesaId) {
    const mesa = this.#mesa(mesaId);
    if (mesa.estado !== 'ABIERTA') throw new Error(`La mesa "${mesa.nombre}" esta cerrada`);
    // La Facade convierte una excepción de la urna en un rechazo: el depósito debe ser todo o nada por sí mismo
    const codigo = nuevoComprobante();
    this.bd.exec('SAVEPOINT urna');
    try {
      this.bd.prepare(`INSERT INTO conteos (eleccion_id, mesa_id, clave, votos) VALUES (?, ?, ?, 1)
        ON CONFLICT (mesa_id, clave) DO UPDATE SET votos = votos + 1`).run(this.eleccionId, mesa.id, String(clave));
      this.bd.prepare('INSERT INTO comprobantes (codigo, eleccion_id, mesa_id) VALUES (?, ?, ?)').run(codigo, this.eleccionId, mesa.id);
      this.bd.exec('RELEASE urna');
    } catch (error) {
      this.bd.exec('ROLLBACK TO urna'); this.bd.exec('RELEASE urna');
      throw new Error(/CONTEO_PROTEGIDO/.test(error.message) ? `La mesa "${mesa.nombre}" no recibe votos` : 'No se pudo depositar el voto');
    }
    // El evento de auditoría lleva la mesa, pero NO el comprobante: así no se relaciona un comprobante con una hora
    LoggerCentralizado.obtenerInstancia().registrar('AUDITORIA_VOTO', 'Voto registrado', { mesa: mesa.nombre, canal: mesa.canal });
    return codigo;
  }
  cerrarMesa(mesaId) {
    const mesa = this.#mesa(mesaId);
    if (mesa.estado === 'CERRADA') throw new Error(`La mesa "${mesa.nombre}" ya esta cerrada`);
    this.bd.prepare("UPDATE mesas SET estado = 'CERRADA', cerrada_en = ? WHERE id = ?").run(new Date().toISOString(), mesa.id);
  }
  todasCerradas() { return this.bd.prepare("SELECT COUNT(*) n FROM mesas WHERE eleccion_id = ? AND estado = 'ABIERTA'").get(this.eleccionId).n === 0; }
  getTotalVotos() { return this.bd.prepare('SELECT IFNULL(SUM(votos), 0) n FROM conteos WHERE eleccion_id = ?').get(this.eleccionId).n; }
}

/** Implementador del Bridge: transporte SMS SIMULADO (guarda el mensaje en el buzón del teléfono). */
class CanalSMSSimulado extends CanalEnvio {
  constructor(bd, telefono) { super(); this.bd = bd; this.telefono = telefono; }
  enviar(destinatario, contenido) {
    this.bd.prepare('INSERT INTO sms_simulados (telefono, texto, enviado_en) VALUES (?, ?, ?)').run(this.telefono, contenido.slice(0, 160), Date.now());
    return `[SMS simulado -> ${destinatario}] ${contenido.slice(0, 160)}`;
  }
}

const hashOtp = (codigo, sal) => crypto.createHash('sha256').update(sal).update(String(codigo)).digest();

class ServicioVotacion {
  constructor(bd, auditoria, elecciones, eventos) { this.bd = bd; this.auditoria = auditoria; this.elecciones = elecciones; this.eventos = eventos; }

  /** Tarjetón de una mesa (FLYWEIGHT). Público con la elección en curso; antes, solo para operadores (vista previa). */
  tarjeton(eleccionId, mesaId, identidad) {
    const e = cargarEleccion(this.bd, eleccionId);
    // En preparación (estados editables) el tarjetón solo es una vista previa para operadores
    if (estadoDe(e.estado).esEditable()) this.elecciones.contextoOperador(e.id, identidad);
    const mesa = this.bd.prepare('SELECT * FROM mesas WHERE id = ? AND eleccion_id = ?').get(enteroId(mesaId, 'Mesa'), e.id);
    if (!mesa) throw new HttpError(404, 'La mesa no existe en esta elección', 'MESA_INEXISTENTE');
    const opciones = this.bd.prepare("SELECT * FROM opciones WHERE eleccion_id = ? AND estado = 'ACTIVA' ORDER BY posicion").all(e.id);
    const reglas = JSON.parse(e.reglas);
    if (opciones.length === 0) return { mesa: mesa.nombre, mesaId: mesa.id, opciones: [], votoBlanco: reglas.votoEnBlanco !== false ? VOTO_BLANCO : null };
    const porCodigo = new Map(opciones.map((o) => [String(o.id), o]));
    const fabrica = new FabricaCandidatos((codigo) => {
      const o = porCodigo.get(codigo);
      return o ? { nombre: o.nombre, partido: o.lista, propuesta: o.descripcion } : null;
    });
    const t = new Tarjeton(mesa.nombre, opciones.map((o) => String(o.id)), fabrica);
    return {
      mesa: mesa.nombre, mesaId: mesa.id, virtual: mesa.canal === 'VIRTUAL',
      opciones: t.opciones.map((op) => ({ posicion: op.posicion, codigo: op.candidato.codigo, nombre: op.candidato.nombre, partido: op.candidato.partido, propuesta: op.candidato.propuesta })),
      votoBlanco: reglas.votoEnBlanco !== false ? VOTO_BLANCO : null,
      instanciasCompartidas: fabrica.getTotalInstancias(),
    };
  }

  /** Emite un código para el canal virtual. La respuesta es la misma exista o no el votante. */
  pedirCodigo(eleccionId, documentoEntrada) {
    return this.bd.transaccion(() => {
      const e = cargarEleccion(this.bd, eleccionId);
      // CHAIN OF RESPONSIBILITY: canal virtual habilitado → recibe votos → horario → documento
      const { documento, reglas } = cadenaPedirCodigo().validar(new SolicitudVoto({ bd: this.bd, eleccion: e, entrada: { documento: documentoEntrada } }));
      const minutos = reglas.otpMinutos ?? 5;
      const v = this.bd.prepare('SELECT * FROM votantes WHERE eleccion_id = ? AND documento = ?').get(e.id, documento);
      const elegible = v && v.habilitado === 1 && v.telefono && !this.bd.prepare('SELECT 1 FROM participacion WHERE votante_id = ?').get(v.id);
      if (elegible) {
        const ahora = Date.now();
        this.bd.prepare('DELETE FROM emisiones_otp WHERE en < ?').run(ahora - VENTANA_EMISIONES_MS);
        const emitidos = this.bd.prepare('SELECT COUNT(*) n FROM emisiones_otp WHERE eleccion_id = ? AND votante_id = ?').get(e.id, v.id).n;
        if (emitidos >= (reglas.otpMaxEmisiones ?? 3)) throw new HttpError(429, 'Se alcanzó el límite de códigos. Intenta en unos minutos', 'OTP_LIMITE');
        const codigo = String(crypto.randomInt(100000, 1000000));
        const sal = crypto.randomBytes(16);
        this.bd.prepare(`INSERT INTO codigos_otp (eleccion_id, votante_id, sal, hash, expira_en, intentos, emitido_en) VALUES (?, ?, ?, ?, ?, 0, ?)
          ON CONFLICT (eleccion_id, votante_id) DO UPDATE SET sal = excluded.sal, hash = excluded.hash, expira_en = excluded.expira_en, intentos = 0, emitido_en = excluded.emitido_en`)
          .run(e.id, v.id, sal, hashOtp(codigo, sal), ahora + minutos * 60000, ahora);
        this.bd.prepare('INSERT INTO emisiones_otp (eleccion_id, votante_id, en) VALUES (?, ?, ?)').run(e.id, v.id, ahora);
        this.bd.prepare('DELETE FROM sms_simulados WHERE enviado_en < ?').run(ahora - RETENCION_SMS_MS);
        // Bridge: tipo de notificación × canal. El destinatario que queda en la auditoría va enmascarado.
        new NotificacionCodigoVerificacion(new CanalSMSSimulado(this.bd, v.telefono)).enviar(enMascara(v.telefono), { codigo, minutos });
      }
      return { mensaje: MENSAJE_OTP, venceEnMinutos: minutos };
    });
  }

  #otpValido(eleccionId, votanteId, codigo, maxIntentos) {
    const f = this.bd.prepare('SELECT * FROM codigos_otp WHERE eleccion_id = ? AND votante_id = ?').get(eleccionId, votanteId);
    if (!f) return false;
    if (Date.now() > f.expira_en) { this.bd.prepare('DELETE FROM codigos_otp WHERE eleccion_id = ? AND votante_id = ?').run(eleccionId, votanteId); return false; }
    const ok = /^\d{6}$/.test(codigo) && crypto.timingSafeEqual(hashOtp(codigo, f.sal), f.hash);
    if (!ok) {
      if (f.intentos + 1 >= maxIntentos) this.bd.prepare('DELETE FROM codigos_otp WHERE eleccion_id = ? AND votante_id = ?').run(eleccionId, votanteId);
      else this.bd.prepare('UPDATE codigos_otp SET intentos = intentos + 1 WHERE eleccion_id = ? AND votante_id = ?').run(eleccionId, votanteId);
    }
    return ok;
  }

  /**
   * Emite un voto por la FACADE.
   * @param {{canal, documento, opcion, mesaId, otp, dispositivoId}} solicitud  opcion: id de la opción o 'VOTO_BLANCO'
   */
  votar(eleccionId, solicitud, identidad) {
    const e = cargarEleccion(this.bd, eleccionId);
    // CHAIN OF RESPONSIBILITY: validaciones previas a la Facade, en el mismo orden y con los mismos errores
    const s = cadenaVoto(solicitud.canal).validar(new SolicitudVoto({ bd: this.bd, eleccion: e, identidad, entrada: solicitud }));
    const { canal, documento, reglas, opcion: clave } = s;

    let { mesa, votante } = s;
    let datosVotante; let fabricaCanal; let operadorId = null;
    if (canal === 'PRESENCIAL') {
      operadorId = identidad.operadorId;
      // La cadena ya comprobó que quien habilita es jurado vigente de ESTA mesa: la verificación asistida es real
      datosVotante = { identificacion: documento, verificadoPorEncargado: true };
      fabricaCanal = new FabricaVotacionPresencial();
    } else {
      // Preparación del canal virtual (fuera de la cadena: no rechaza, prepara lo que verifica la Facade)
      mesa = this.bd.prepare("SELECT * FROM mesas WHERE eleccion_id = ? AND canal = 'VIRTUAL'").get(e.id);
      solicitud.dispositivoId = s.dispositivoId;
      votante = this.bd.prepare('SELECT * FROM votantes WHERE eleccion_id = ? AND documento = ?').get(e.id, documento);
      const otp = String(solicitud.otp ?? '');
      const valido = votante ? this.#otpValido(e.id, votante.id, otp, reglas.otpMaxIntentos ?? 5) : false;
      // El Autenticador virtual compara lo digitado con lo esperado; lo esperado solo existe si el código del servidor coincide
      datosVotante = { otpIngresado: otp, otpEsperado: valido ? otp : undefined };
      fabricaCanal = new FabricaVotacionVirtual();
    }

    const facade = new ProcesoVotacionFacade({
      verificador: new VerificadorPadronBD(this.bd, e.id),
      fabricaCanal,
      urna: new UrnaPersistente(this.bd, e.id),
      registroVotantes: new RegistroParticipacionBD(this.bd, e.id, { canal, mesaId: mesa.id, operadorId }),
    });
    let resultado;
    try {
      resultado = this.bd.transaccion(() => facade.emitirVoto({ documento, datosVotante, candidato: clave, mesa: mesa.id, dispositivoId: solicitud.dispositivoId }));
    } catch (error) {
      // Defensa en profundidad: si la base rechaza el registro (p. ej. un segundo voto simultáneo), no queda nada
      if (/UNIQUE constraint failed: participacion/.test(error.message)) return { exito: false, mensaje: 'El votante ya emitio su voto' };
      if (/VOTACION_NO_DISPONIBLE|CONTEO_PROTEGIDO/.test(error.message)) throw new HttpError(409, 'La mesa o la elección ya no reciben votos', 'VOTACION_NO_DISPONIBLE');
      throw error;
    }
    if (!resultado.exito) return { exito: false, mensaje: resultado.mensaje };
    if (votante) this.bd.prepare('DELETE FROM codigos_otp WHERE eleccion_id = ? AND votante_id = ?').run(e.id, votante.id);
    // Del comprobante de la Facade solo sale el código anónimo: su `contenido` incluye la opción elegida
    return { exito: true, mensaje: 'Voto registrado', comprobante: resultado.datos.idVotoAnonimo, canal, mesa: mesa.nombre };
  }

  /** Cierra una mesa por la Facade. El jurado, solo la suya; la urna virtual, solo el administrador. */
  cerrarMesa(eleccionId, mesaId, identidad) {
    return this.bd.transaccion(() => {
      const eleccion = cargarEleccion(this.bd, eleccionId);
      if (!identidad?.operadorId) throw new HttpError(401, 'Esta operación requiere iniciar sesión como operador', 'SESION_REQUERIDA');
      const mesa = this.bd.prepare('SELECT * FROM mesas WHERE id = ? AND eleccion_id = ?').get(enteroId(mesaId, 'Mesa'), eleccion.id);
      if (!mesa) throw new HttpError(404, 'La mesa no existe en esta elección', 'MESA_INEXISTENTE');
      // Mismas reglas que accionesPermitidas('cerrarMesa'), con consultas directas: el administrador, cualquiera; el jurado, solo la suya
      const admin = esAdminDe(this.bd, identidad, eleccion.id);
      if (!admin && !esJuradoDe(this.bd, identidad, eleccion.id, mesa.id)) {
        const esJurado = this.bd.prepare("SELECT 1 FROM asignaciones WHERE eleccion_id = ? AND operador_id = ? AND rol = 'JURADO' AND hasta IS NULL").get(eleccion.id, identidad.operadorId);
        throw new HttpError(403, esJurado ? 'Esta mesa no está asignada a tu cuenta de jurado' : 'No puedes cerrar mesas con tu rol en esta elección', esJurado ? 'MESA_NO_ASIGNADA' : 'OPERACION_NO_PERMITIDA');
      }
      if (!estadoDe(eleccion.estado).recibeVotos()) throw new HttpError(409, 'La elección no está en curso', 'VOTACION_NO_DISPONIBLE');
      const facade = new ProcesoVotacionFacade({ verificador: new VerificadorPadronBD(this.bd, eleccion.id), fabricaCanal: new FabricaVotacionPresencial(), urna: new UrnaPersistente(this.bd, eleccion.id) });
      const r = facade.cerrarMesa(mesa.id);
      if (!r.exito) throw new HttpError(409, r.mensaje.includes('ya esta cerrada') ? 'La mesa ya está cerrada' : r.mensaje, 'MESA_CERRADA');
      this.bd.prepare('UPDATE mesas SET cerrada_por = ? WHERE id = ?').run(identidad.operadorId, mesa.id);
      this.auditoria.registrar('INFO', 'Mesa cerrada', {
        mesa: mesa.nombre, votosEnMesa: this.bd.prepare('SELECT IFNULL(SUM(votos), 0) n FROM conteos WHERE mesa_id = ?').get(mesa.id).n,
        participacionEnMesa: this.bd.prepare('SELECT COUNT(*) n FROM participacion WHERE mesa_id = ?').get(mesa.id).n,
      });
      // Quien reacciona al cierre (p. ej. el cierre automático de la elección) se suscribe al evento
      this.eventos.notificar(crearEvento(EVENTOS.MESA_CERRADA, eleccion, { mesaId: mesa.id, mesa: mesa.nombre }));
      return { mensaje: `Mesa "${mesa.nombre}" cerrada` };
    });
  }

  verificarComprobante(codigo) {
    const c = texto(String(codigo ?? ''), 40).toUpperCase();
    const f = this.bd.prepare('SELECT c.codigo, e.nombre eleccion, e.id eleccion_id, m.nombre mesa, m.canal FROM comprobantes c JOIN elecciones e ON e.id = c.eleccion_id JOIN mesas m ON m.id = c.mesa_id WHERE c.codigo = ?').get(c);
    return f ? { existe: true, eleccion: f.eleccion, eleccionId: f.eleccion_id, mesa: f.mesa, canal: f.canal } : { existe: false };
  }

  /** Buzón del teléfono SIMULADO (último hora). */
  buzonSimulado(telefonoEntrada) {
    const telefono = String(telefonoEntrada ?? '').replace(/[\s().-]/g, '');
    if (!/^\+\d{8,15}$/.test(telefono)) throw new HttpError(400, 'Indica el teléfono en formato internacional (+57...)', 'CONTACTO_INVALIDO');
    return this.bd.prepare('SELECT texto, enviado_en FROM sms_simulados WHERE telefono = ? AND enviado_en >= ? ORDER BY id DESC LIMIT 10')
      .all(telefono, Date.now() - RETENCION_SMS_MS).map((m) => ({ texto: m.texto, recibido: new Date(m.enviado_en).toISOString() }));
  }
}

module.exports = { ServicioVotacion, CanalSMSSimulado, UrnaPersistente, VerificadorPadronBD, RegistroParticipacionBD };
