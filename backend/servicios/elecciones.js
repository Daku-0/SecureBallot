/**
 * Elecciones: creación, configuración, consulta y ciclo de vida.
 */
const { EVENTOS, crearEvento } = require('../eventos/publicador-eventos');
const { HttpError } = require('../http-utils');
const { texto, requerido, fecha, ahoraISO, cargarEleccion, exigirEditable } = require('./comun');
const { MODALIDADES, usaPresencial, usaVirtual, revisarConfiguracion, esEditable } = require('../dominio/ciclo-vida');
const { ESTADOS, estadoDe } = require('../dominio/estados-eleccion');
const { CicloVidaEleccion } = require('../dominio/ciclo-vida-eleccion');
const { normalizarReglas, leerReglas } = require('../dominio/reglas');
const { rolesEn, puedeVer, accionesPermitidas, exigir } = require('../dominio/permisos');
const { EleccionBuilderEstandar } = require('../../Semana05_builder/eleccion-builder');
const { EleccionPrototipo } = require('../../Semana05_Prototype/eleccion-prototipo');

const TIPOS = ['ESTUDIANTIL', 'INSTITUCIONAL', 'MUNICIPAL', 'DEPARTAMENTAL', 'NACIONAL', 'OTRA'];
const NOMBRE_URNA_VIRTUAL = 'Urna virtual';
const JUSTIFICACION = { minimo: 10, maximo: 500 };

function exigirJustificacion(valor) {
  const j = texto(valor, JUSTIFICACION.maximo + 1);
  if (j.length < JUSTIFICACION.minimo || j.length > JUSTIFICACION.maximo) {
    throw new HttpError(400, `La justificación debe tener entre ${JUSTIFICACION.minimo} y ${JUSTIFICACION.maximo} caracteres`, 'JUSTIFICACION_INVALIDA');
  }
  return j;
}

class ServicioElecciones {
  constructor(bd, auditoria, eventos) { this.bd = bd; this.auditoria = auditoria; this.eventos = eventos; }

  /** Carga la elección y calcula roles y acciones de quien pregunta. */
  contexto(id, identidad) {
    const eleccion = cargarEleccion(this.bd, id);
    const roles = rolesEn(this.bd, identidad, eleccion.id);
    return { eleccion, roles, acciones: accionesPermitidas(eleccion, roles), reglas: leerReglas(eleccion.reglas), ciclo: new CicloVidaEleccion(eleccion) };
  }

  /** Igual que contexto(), pero exige que la persona tenga algún rol en la elección. */
  contextoOperador(id, identidad) {
    const c = this.contexto(id, identidad);
    if (!puedeVer(c.roles)) throw new HttpError(403, 'No tienes asignaciones en esta elección', 'OPERACION_NO_PERMITIDA');
    return c;
  }

  #sincronizarUrnaVirtual(eleccion) {
    const existe = this.bd.prepare("SELECT id FROM mesas WHERE eleccion_id = ? AND canal = 'VIRTUAL'").get(eleccion.id);
    if (usaVirtual(eleccion.modalidad) && !existe) {
      this.bd.prepare("INSERT INTO mesas (eleccion_id, nodo_id, nombre, canal) VALUES (?, NULL, ?, 'VIRTUAL')").run(eleccion.id, NOMBRE_URNA_VIRTUAL);
    } else if (!usaVirtual(eleccion.modalidad) && existe) {
      this.bd.prepare('DELETE FROM mesas WHERE id = ?').run(existe.id);
    }
  }

  #leerDatos(datos, base = {}) {
    const r = {};
    if (datos.nombre !== undefined || !base.nombre) r.nombre = requerido(datos.nombre ?? base.nombre, 'Nombre', { min: 3, max: 120 });
    if (datos.descripcion !== undefined) r.descripcion = texto(datos.descripcion, 2000);
    if (datos.tipo !== undefined || !base.tipo) {
      r.tipo = datos.tipo ?? 'OTRA';
      if (!TIPOS.includes(r.tipo)) throw new HttpError(400, `Tipo de elección no válido (${TIPOS.join(', ')})`, 'DATOS_INVALIDOS');
    }
    if (datos.modalidad !== undefined || !base.modalidad) {
      r.modalidad = datos.modalidad ?? 'PRESENCIAL';
      if (!MODALIDADES.includes(r.modalidad)) throw new HttpError(400, 'Modalidad no válida (PRESENCIAL, VIRTUAL o MIXTA)', 'DATOS_INVALIDOS');
    }
    for (const [campo, columna, nombre] of [['fechaInscripcion', 'fecha_inscripcion', 'Inscripción'], ['fechaPreparacion', 'fecha_preparacion', 'Preparación'],
      ['fechaApertura', 'fecha_apertura', 'Apertura'], ['fechaCierre', 'fecha_cierre', 'Cierre']]) {
      if (datos[campo] !== undefined) r[columna] = fecha(datos[campo], nombre);
    }
    if (datos.reglas !== undefined) r.reglas = JSON.stringify(normalizarReglas(datos.reglas, base.reglas ? leerReglas(base.reglas) : undefined));
    return r;
  }

  crear(datos, identidad) {
    if (!identidad.adminPlataforma) throw new HttpError(403, 'Solo el administrador de la plataforma crea elecciones', 'OPERACION_NO_PERMITIDA');
    return this.bd.transaccion(() => {
      const d = this.#leerDatos(datos);
      const ahora = ahoraISO();
      const r = this.bd.prepare(`INSERT INTO elecciones (nombre, descripcion, tipo, modalidad, fecha_inscripcion, fecha_preparacion, fecha_apertura, fecha_cierre,
        reglas, creada_por, creada_en, actualizada_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(d.nombre, d.descripcion ?? '', d.tipo, d.modalidad, d.fecha_inscripcion ?? null, d.fecha_preparacion ?? null,
          d.fecha_apertura ?? null, d.fecha_cierre ?? null, d.reglas ?? JSON.stringify(normalizarReglas({})), identidad.operadorId, ahora, ahora);
      const eleccion = cargarEleccion(this.bd, r.lastInsertRowid);
      this.#sincronizarUrnaVirtual(eleccion);
      this.auditoria.registrar('INFO', 'Eleccion creada', { nombre: eleccion.nombre, tipo: eleccion.tipo, modalidad: eleccion.modalidad }, { eleccionId: eleccion.id });
      return eleccion.id;
    });
  }

  actualizar(id, datos, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion, acciones } = this.contextoOperador(id, identidad);
      exigir(acciones, 'editarConfiguracion', 'modificar la configuración');
      exigirEditable(eleccion);
      const d = this.#leerDatos(datos, eleccion);
      const columnas = Object.keys(d).filter((c) => d[c] !== eleccion[c]);
      if (columnas.length === 0) return;
      this.bd.prepare(`UPDATE elecciones SET ${columnas.map((c) => `${c} = ?`).join(', ')}, actualizada_en = ? WHERE id = ?`)
        .run(...columnas.map((c) => d[c]), ahoraISO(), eleccion.id);
      const cambios = Object.fromEntries(columnas.map((c) => [c, { antes: eleccion[c], despues: d[c] }]));
      this.auditoria.registrar('INFO', 'Configuracion de la eleccion modificada', { cambios });
      if (d.modalidad) this.#sincronizarUrnaVirtual({ ...eleccion, modalidad: d.modalidad });
      this.eventos.notificar(crearEvento(EVENTOS.CONFIGURACION_MODIFICADA, eleccion, { origen: 'configuracion' }));
    });
  }

  listar(identidad) {
    const filas = identidad.adminPlataforma
      ? this.bd.prepare('SELECT * FROM elecciones ORDER BY id DESC').all()
      : this.bd.prepare(`SELECT DISTINCT e.* FROM elecciones e JOIN asignaciones a ON a.eleccion_id = e.id
          WHERE a.operador_id = ? AND a.hasta IS NULL ORDER BY e.id DESC`).all(identidad.operadorId);
    return filas.map((e) => {
      const r = rolesEn(this.bd, identidad, e.id);
      return { ...this.#resumen(e), misRoles: r.roles };
    });
  }

  #resumen(e) {
    return {
      id: e.id, nombre: e.nombre, descripcion: e.descripcion, tipo: e.tipo, modalidad: e.modalidad, estado: e.estado,
      fechaInscripcion: e.fecha_inscripcion, fechaPreparacion: e.fecha_preparacion, fechaApertura: e.fecha_apertura, fechaCierre: e.fecha_cierre,
      creadaEn: e.creada_en, actualizadaEn: e.actualizada_en,
    };
  }

  #totales(id) {
    const una = (sql) => this.bd.prepare(sql).get(id);
    return {
      mesasPresenciales: una("SELECT COUNT(*) n FROM mesas WHERE eleccion_id = ? AND canal = 'PRESENCIAL'").n,
      mesasCerradas: una("SELECT COUNT(*) n FROM mesas WHERE eleccion_id = ? AND estado = 'CERRADA'").n,
      totalMesas: una('SELECT COUNT(*) n FROM mesas WHERE eleccion_id = ?').n,
      urnaVirtual: una("SELECT COUNT(*) n FROM mesas WHERE eleccion_id = ? AND canal = 'VIRTUAL'").n > 0,
      unidades: una('SELECT COUNT(*) n FROM nodos WHERE eleccion_id = ?').n,
      opciones: una("SELECT COUNT(*) n FROM opciones WHERE eleccion_id = ? AND estado = 'ACTIVA'").n,
      votantes: una('SELECT COUNT(*) n FROM votantes WHERE eleccion_id = ? AND habilitado = 1').n,
    };
  }

  detalle(id, identidad) {
    const { eleccion, roles, acciones, reglas } = this.contextoOperador(id, identidad);
    const totales = this.#totales(eleccion.id);
    if (acciones.includes('consultarParticipacion')) {
      totales.participacion = this.bd.prepare('SELECT COUNT(*) n FROM participacion WHERE eleccion_id = ?').get(eleccion.id).n;
    }
    const misMesas = roles.mesas.length
      ? this.bd.prepare(`SELECT id, nombre, estado, canal FROM mesas WHERE id IN (${roles.mesas.map(() => '?').join(',')}) ORDER BY nombre`).all(...roles.mesas)
      : [];
    return {
      ...this.#resumen(eleccion), reglas, totales, misRoles: roles.roles, misMesas, accionesPermitidas: acciones,
      revision: esEditable(eleccion.estado) && roles.admin ? revisarConfiguracion(this.bd, eleccion, reglas) : null,
      escrutinioDisponible: Boolean(eleccion.escrutinio),
      justificacion: JUSTIFICACION,
    };
  }

  /** Datos públicos (votantes y ciudadanía): solo elecciones ya iniciadas. */
  listarPublicas() {
    // Qué estados se listan lo decide cada estado (State)
    const publicos = ESTADOS.filter((clave) => estadoDe(clave).enListadoPublico());
    return this.bd.prepare(`SELECT * FROM elecciones WHERE estado IN (${publicos.map(() => '?').join(', ')}) ORDER BY fecha_apertura DESC`)
      .all(...publicos).map((e) => ({ ...this.#resumen(e), totales: this.#totales(e.id) }));
  }

  detallePublico(id) {
    const e = cargarEleccion(this.bd, id);
    if (!estadoDe(e.estado).visibleAlPublico()) throw new HttpError(404, 'La elección no existe', 'ELECCION_INEXISTENTE');
    const reglas = leerReglas(e.reglas);
    const urna = this.bd.prepare("SELECT id, estado FROM mesas WHERE eleccion_id = ? AND canal = 'VIRTUAL'").get(e.id);
    return {
      ...this.#resumen(e), totales: this.#totales(e.id), reglas: { votoEnBlanco: reglas.votoEnBlanco, condiciones: reglas.condiciones },
      urnaVirtual: urna ? { id: urna.id, abierta: urna.estado === 'ABIERTA' } : null,
    };
  }

  // --- Ciclo de vida -------------------------------------------------------------

  /** Aplica una transición por el contexto del patrón State (valida con el estado, guarda y audita). */
  #transitar(ciclo, operacion, evento, contexto = {}) {
    return ciclo.transitar(operacion, { bd: this.bd, auditoria: this.auditoria, evento, contexto });
  }

  marcarConfigurada(id, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion, acciones, reglas, ciclo } = this.contextoOperador(id, identidad);
      exigir(acciones, 'marcarConfigurada', 'marcar la elección como configurada');
      const revision = revisarConfiguracion(this.bd, eleccion, reglas);
      if (!revision.lista) throw new HttpError(409, `La configuración tiene problemas: ${revision.errores.join(' ')}`, 'CONFIGURACION_INCOMPLETA');
      this.#transitar(ciclo, 'configurar', 'Eleccion marcada como configurada', { advertencias: revision.advertencias });
    });
  }

  volverABorrador(id, identidad) {
    return this.bd.transaccion(() => {
      const { acciones, ciclo } = this.contextoOperador(id, identidad);
      exigir(acciones, 'volverABorrador', 'devolver la elección a borrador');
      this.#transitar(ciclo, 'volverABorrador', 'Eleccion devuelta a borrador');
    });
  }

  iniciar(id, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion, acciones, reglas, ciclo } = this.contextoOperador(id, identidad);
      exigir(acciones, 'iniciar', 'iniciar la elección');
      const revision = revisarConfiguracion(this.bd, eleccion, reglas);
      if (!revision.lista) throw new HttpError(409, `La configuración tiene problemas: ${revision.errores.join(' ')}`, 'CONFIGURACION_INCOMPLETA');
      if (Date.now() < Date.parse(eleccion.fecha_apertura)) {
        throw new HttpError(409, `La elección no puede iniciarse antes de su fecha de apertura (${eleccion.fecha_apertura})`, 'FUERA_DE_HORARIO');
      }
      const resumen = {
        opciones: this.bd.prepare("SELECT id, posicion, nombre, lista FROM opciones WHERE eleccion_id = ? AND estado = 'ACTIVA' ORDER BY posicion").all(eleccion.id),
        mesas: this.bd.prepare('SELECT COUNT(*) n FROM mesas WHERE eleccion_id = ?').get(eleccion.id).n,
        votantesHabilitados: this.bd.prepare('SELECT COUNT(*) n FROM votantes WHERE eleccion_id = ? AND habilitado = 1').get(eleccion.id).n,
        reglas,
      };
      // La foto de lo que quedó congelado al iniciar queda en la auditoría
      this.#transitar(ciclo, 'iniciar', 'Eleccion iniciada', resumen);
    });
  }

  /** Cierra la elección: exige todas las mesas cerradas, o que ya haya pasado la hora de cierre (cierra las que falten). */
  cerrar(id, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion, acciones, ciclo } = this.contextoOperador(id, identidad);
      exigir(acciones, 'cerrarEleccion', 'cerrar la elección');
      const abiertas = this.bd.prepare("SELECT id, nombre FROM mesas WHERE eleccion_id = ? AND estado = 'ABIERTA'").all(eleccion.id);
      if (abiertas.length && Date.now() < Date.parse(eleccion.fecha_cierre)) {
        throw new HttpError(409, `Aún hay ${abiertas.length} mesa(s) abierta(s) y no ha llegado la hora de cierre`, 'MESAS_ABIERTAS');
      }
      const ahora = ahoraISO();
      for (const m of abiertas) {
        this.bd.prepare("UPDATE mesas SET estado = 'CERRADA', cerrada_en = ?, cerrada_por = ? WHERE id = ?").run(ahora, identidad.operadorId, m.id);
        this.auditoria.registrar('INFO', 'Mesa cerrada', { mesa: m.nombre, motivo: 'Cierre de la elección al vencer el horario' });
      }
      this.#transitar(ciclo, 'cerrar', 'Eleccion cerrada', { mesasCerradasAlCierre: abiertas.length });
    });
  }

  /** Si se cierra la última mesa, la elección pasa a CERRADA automáticamente. */
  cerrarSiNoQuedanMesas(eleccionId) {
    const ciclo = new CicloVidaEleccion(cargarEleccion(this.bd, eleccionId));
    if (!ciclo.recibeVotos()) return;
    const abiertas = this.bd.prepare("SELECT COUNT(*) n FROM mesas WHERE eleccion_id = ? AND estado = 'ABIERTA'").get(ciclo.eleccion.id).n;
    if (abiertas === 0) this.#transitar(ciclo, 'cerrar', 'Eleccion cerrada', { motivo: 'Se cerró la última mesa' });
  }

  cancelar(id, justificacion, identidad) {
    return this.bd.transaccion(() => {
      const { acciones, ciclo } = this.contextoOperador(id, identidad);
      exigir(acciones, 'cancelar', 'cancelar la elección');
      const j = exigirJustificacion(justificacion);
      this.#transitar(ciclo, 'cancelar', 'Eleccion cancelada', { justificacion: j });
    });
  }

  archivar(id, justificacion, identidad) {
    return this.bd.transaccion(() => {
      const { acciones, ciclo } = this.contextoOperador(id, identidad);
      exigir(acciones, 'archivar', 'archivar la elección');
      const j = exigirJustificacion(justificacion);
      this.#transitar(ciclo, 'archivar', 'Eleccion archivada', { justificacion: j });
    });
  }

  /**
   * Duplica la configuración de una elección como un BORRADOR nuevo.
   * BUILDER (semana 5): arma el producto Eleccion con lo que hay en la base.
   * PROTOTYPE (semana 5): lo clona en profundidad; la copia se guarda sin votantes,
   * personal, votos ni fechas (cada proceso tiene los suyos).
   */
  duplicar(id, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion, acciones, reglas } = this.contextoOperador(id, identidad);
      exigir(acciones, 'duplicar', 'duplicar elecciones');
      const nodos = this.bd.prepare('SELECT * FROM nodos WHERE eleccion_id = ?').all(eleccion.id);
      const porId = new Map(nodos.map((n) => [n.id, n]));
      const rutaDe = (nodoId) => {
        const ruta = [];
        for (let n = porId.get(nodoId); n; n = porId.get(n.padre_id)) ruta.unshift({ nombre: n.nombre, nivel: n.nivel, esPuesto: n.es_puesto === 1 });
        return ruta;
      };
      const builder = new EleccionBuilderEstandar()
        .definirNombre(`Copia de ${eleccion.nombre}`.slice(0, 120))
        .permitirVotoBlanco(reglas.votoEnBlanco)
        .definirFechas(null, null);
      for (const o of this.bd.prepare("SELECT * FROM opciones WHERE eleccion_id = ? AND estado = 'ACTIVA' ORDER BY posicion").all(eleccion.id)) {
        builder.agregarCandidato({ nombre: o.nombre, lista: o.lista, descripcion: o.descripcion });
      }
      for (const m of this.bd.prepare("SELECT * FROM mesas WHERE eleccion_id = ? AND canal = 'PRESENCIAL' ORDER BY id").all(eleccion.id)) {
        builder.agregarMesa({ nombre: m.nombre, ruta: rutaDe(m.nodo_id) });
      }
      // Las unidades sin mesas también forman parte de la estructura
      const conMesa = new Set(this.bd.prepare('SELECT DISTINCT nodo_id FROM mesas WHERE eleccion_id = ? AND nodo_id IS NOT NULL').all(eleccion.id).map((f) => f.nodo_id));
      const hojasSinMesa = nodos.filter((n) => !conMesa.has(n.id) && !nodos.some((h) => h.padre_id === n.id));
      const copia = new EleccionPrototipo(builder.obtenerEleccion()).clonar().eleccion;

      const nuevaId = this.crear({
        nombre: copia.nombre, descripcion: eleccion.descripcion, tipo: eleccion.tipo, modalidad: eleccion.modalidad,
        reglas: { ...reglas, votoEnBlanco: copia.permiteVotoBlanco },
      }, identidad);
      this.bd.prepare('UPDATE elecciones SET origen_id = ? WHERE id = ?').run(eleccion.id, nuevaId);
      const nodosCreados = new Map();
      const asegurarRuta = (ruta) => {
        let padre = null; let clave = '';
        for (const paso of ruta) {
          clave += `/${paso.nombre}`;
          if (!nodosCreados.has(clave)) {
            const r = this.bd.prepare('INSERT INTO nodos (eleccion_id, padre_id, nombre, nivel, es_puesto) VALUES (?, ?, ?, ?, ?)')
              .run(nuevaId, padre, paso.nombre, paso.nivel, paso.esPuesto ? 1 : 0);
            nodosCreados.set(clave, Number(r.lastInsertRowid));
          }
          padre = nodosCreados.get(clave);
        }
        return padre;
      };
      for (const m of copia.mesas) {
        this.bd.prepare("INSERT INTO mesas (eleccion_id, nodo_id, nombre, canal) VALUES (?, ?, ?, 'PRESENCIAL')").run(nuevaId, asegurarRuta(m.ruta), m.nombre);
      }
      for (const n of hojasSinMesa) asegurarRuta(rutaDe(n.id));
      copia.candidatos.forEach((c, i) => {
        this.bd.prepare('INSERT INTO opciones (eleccion_id, posicion, nombre, lista, descripcion) VALUES (?, ?, ?, ?, ?)').run(nuevaId, i + 1, c.nombre, c.lista, c.descripcion);
      });
      this.auditoria.registrar('INFO', 'Eleccion duplicada como borrador', { origen: eleccion.id, nombreOrigen: eleccion.nombre }, { eleccionId: nuevaId });
      return nuevaId;
    });
  }
}

module.exports = { ServicioElecciones, exigirJustificacion, TIPOS, NOMBRE_URNA_VIRTUAL, JUSTIFICACION };
