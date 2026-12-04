/**
 * Escrutinio, resultados y publicación.
 *
 *  - COMPOSITE: la estructura de la elección se arma como árbol de UnidadElectoral
 *    (semana 8) cuyas hojas son MesaPersistida (hoja nueva que lee sus conteos de la base).
 *    El consolidado sale de ServicioResultadosReal (semana 10) sobre la raíz.
 *  - Escrutinio: con la elección CERRADA se levanta un acta por mesa (votos, participación y
 *    comprobantes deben coincidir), se consolida y se guarda una FOTO inmutable con su huella.
 *  - PROXY: las consultas pasan por Protección (rol y fase) → Cache → Virtual → servicio sobre la foto.
 *  - DECORATOR: reportes con encabezado, firma, marca de agua y notas.
 *  - BRIDGE: aviso opcional de publicación por el canal SMS simulado.
 */
const crypto = require('crypto');
const { HttpError } = require('../http-utils');
const { texto, ahoraISO, cargarEleccion } = require('./comun');
const { exigir, rolesEn } = require('../dominio/permisos');
const { estadoDe } = require('../dominio/estados-eleccion');
const { ElementoElectoral } = require('../../Semana08_Composite/elemento-electoral');
const { UnidadElectoral } = require('../../Semana08_Composite/unidad-electoral');
const { VOTO_BLANCO } = require('../../Semana08_Composite/mesa-votacion');
const {
  ServicioResultados, ServicioResultadosReal, ProxyVirtualResultados, ProxyCacheResultados, ProxyProteccionResultados, ErrorAccesoResultados,
} = require('../../Semana10_Proxy');
const { ReporteResultadosBase, EncabezadoInstitucional, PieConFirma, MarcaAgua, NotasAlMargen } = require('../../Semana08_Decorator');
const { NotificacionResultadoPublicado } = require('../../Semana07_Bridge/tipos-notificacion');
const { CanalSMSSimulado } = require('./votacion');
const { RE_TELEFONO } = require('./votantes');

/** Hoja del Composite respaldada por la base: conteos de una mesa ya cargados. */
class MesaPersistida extends ElementoElectoral {
  constructor({ id, nombre, cerrada, conteos }) {
    super(nombre);
    this.id = id;
    this.cerrada = cerrada;
    this.conteos = conteos; // { clave: votos }
  }
  getTotalVotos() { return Object.values(this.conteos).reduce((a, b) => a + b, 0); }
  getTotalMesas() { return 1; }
  getResultados() { return { ...this.conteos }; }
  todasCerradas() { return this.cerrada; }
  buscarMesa(nombre) { return this.nombre === nombre ? this : null; }
  mostrar(ind = '') { return `${ind}- Mesa: ${this.nombre} (${this.getTotalVotos()} votos)`; }
}

/** Servicio de resultados sobre la foto inmutable del escrutinio (Real Subject del Proxy en publicación). */
class ServicioResultadosEscrutinio extends ServicioResultados {
  constructor(bd, eleccionId) { super(); this.bd = bd; this.eleccionId = eleccionId; }
  consultar() {
    const f = this.bd.prepare('SELECT escrutinio FROM elecciones WHERE id = ?').get(this.eleccionId);
    return Object.freeze(JSON.parse(f.escrutinio));
  }
}

const huella = (obj) => crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex');

class ServicioEscrutinio {
  constructor(bd, auditoria, elecciones) {
    this.bd = bd; this.auditoria = auditoria; this.elecciones = elecciones;
    this.cadenas = new Map(); // eleccionId -> Cache(Virtual(Real)) compartida
  }

  /** Arma el Composite de la elección con los conteos de cada mesa. */
  #composite(eleccion) {
    const nodos = this.bd.prepare('SELECT * FROM nodos WHERE eleccion_id = ?').all(eleccion.id);
    const mesas = this.bd.prepare('SELECT * FROM mesas WHERE eleccion_id = ?').all(eleccion.id);
    const conteos = new Map();
    for (const c of this.bd.prepare('SELECT mesa_id, clave, votos FROM conteos WHERE eleccion_id = ?').iterate(eleccion.id)) {
      if (!conteos.has(c.mesa_id)) conteos.set(c.mesa_id, {});
      conteos.get(c.mesa_id)[c.clave] = c.votos;
    }
    const raiz = new UnidadElectoral(eleccion.nombre, 'Elección');
    const unidades = new Map(nodos.map((n) => [n.id, new UnidadElectoral(n.nombre, n.nivel)]));
    for (const n of nodos) (n.padre_id ? unidades.get(n.padre_id) : raiz).agregar(unidades.get(n.id));
    const hojas = [];
    for (const m of mesas) {
      const hoja = new MesaPersistida({ id: m.id, nombre: m.nombre, cerrada: m.estado === 'CERRADA', conteos: conteos.get(m.id) || {} });
      (m.nodo_id ? unidades.get(m.nodo_id) : raiz).agregar(hoja);
      hojas.push({ hoja, mesa: m });
    }
    return { raiz, hojas, unidades, nodos };
  }

  #nombres(eleccionId) {
    const m = new Map(this.bd.prepare('SELECT id, nombre, lista FROM opciones WHERE eleccion_id = ?').all(eleccionId).map((o) => [String(o.id), o]));
    return (clave) => (clave === VOTO_BLANCO ? 'Voto en blanco' : m.get(clave)?.nombre ?? clave);
  }

  /** Con la elección CERRADA: actas por mesa, consolidado y foto inmutable. Pasa a EN_ESCRUTINIO. */
  iniciar(eleccionId, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion, acciones, ciclo } = this.elecciones.contextoOperador(eleccionId, identidad);
      exigir(acciones, 'iniciarEscrutinio', 'iniciar el escrutinio');
      const { raiz, hojas, unidades, nodos } = this.#composite(eleccion);
      const participacion = new Map(this.bd.prepare('SELECT mesa_id, COUNT(*) n FROM participacion WHERE eleccion_id = ? GROUP BY mesa_id').all(eleccion.id).map((f) => [f.mesa_id, f.n]));
      const comprobantes = new Map(this.bd.prepare('SELECT mesa_id, COUNT(*) n FROM comprobantes WHERE eleccion_id = ? GROUP BY mesa_id').all(eleccion.id).map((f) => [f.mesa_id, f.n]));
      const actas = hojas.map(({ hoja, mesa }) => {
        const votos = hoja.getTotalVotos();
        const p = participacion.get(mesa.id) || 0; const c = comprobantes.get(mesa.id) || 0;
        return { mesaId: mesa.id, mesa: mesa.nombre, canal: mesa.canal, votos, participacion: p, comprobantes: c, cuadra: votos === p && votos === c, resultados: hoja.getResultados() };
      });
      // Consolidado: RealSubject del Proxy sobre la raíz del Composite
      const total = new ServicioResultadosReal(raiz).consultar();
      const nombre = this.#nombres(eleccion.id);
      const unidad = (n) => {
        const u = unidades.get(n.id);
        return { nombre: n.nombre, nivel: n.nivel, votos: u.getTotalVotos(), mesas: u.getTotalMesas(), resultados: u.getResultados() };
      };
      const escrutinio = {
        eleccion: eleccion.nombre,
        generadoEn: ahoraISO(), generadoPor: identidad.usuario,
        opciones: this.bd.prepare('SELECT id, nombre, lista, posicion FROM opciones WHERE eleccion_id = ? AND estado = \'ACTIVA\' ORDER BY posicion').all(eleccion.id)
          .map((o) => ({ clave: String(o.id), nombre: o.nombre, lista: o.lista, posicion: o.posicion })),
        totalVotos: total.totalVotos, totalMesas: total.totalMesas,
        votosPorCandidato: total.votosPorCandidato, ganador: total.ganador,
        ganadorNombre: total.ganador && total.ganador !== 'EMPATE' ? nombre(total.ganador) : total.ganador,
        participacion: [...participacion.values()].reduce((a, b) => a + b, 0),
        habilitados: this.bd.prepare('SELECT COUNT(*) n FROM votantes WHERE eleccion_id = ? AND habilitado = 1').get(eleccion.id).n,
        actas,
        porUnidad: nodos.map(unidad),
        consistente: actas.every((a) => a.cuadra),
      };
      const hash = huella(escrutinio);
      this.bd.prepare('UPDATE elecciones SET escrutinio = ?, escrutinio_hash = ? WHERE id = ?').run(JSON.stringify(escrutinio), hash, eleccion.id);
      ciclo.transitar('escrutar', {
        bd: this.bd, auditoria: this.auditoria, evento: 'Escrutinio realizado', nivel: escrutinio.consistente ? 'INFO' : 'WARN',
        contexto: {
          totalVotos: escrutinio.totalVotos, participacion: escrutinio.participacion,
          consistente: escrutinio.consistente, actasConDiferencias: actas.filter((a) => !a.cuadra).map((a) => a.mesa), huella: hash,
        },
      });
      this.cadenas.delete(eleccion.id);
      return { consistente: escrutinio.consistente, huella: hash };
    });
  }

  #cadena(eleccionId) {
    if (!this.cadenas.has(eleccionId)) {
      this.cadenas.set(eleccionId, new ProxyCacheResultados(new ProxyVirtualResultados(() => new ServicioResultadosEscrutinio(this.bd, eleccionId))));
    }
    return this.cadenas.get(eleccionId);
  }

  /**
   * Resultados por el PROXY. Operadores: administrador o auditor de la elección, desde el escrutinio.
   * Público: solo con la elección publicada.
   */
  resultados(eleccionId, identidad, { publico = false } = {}) {
    const e = cargarEleccion(this.bd, eleccionId);
    const r = rolesEn(this.bd, identidad, e.id);
    const rol = publico ? 'PUBLICO' : r.admin ? 'ADMIN_ELECTORAL' : r.auditor ? 'AUDITOR' : r.jurado ? 'JURADO' : 'PUBLICO';
    const estado = estadoDe(e.estado);
    const publicados = estado.resultadosPublicos();
    const proxy = new ProxyProteccionResultados(this.#cadena(e.id), { usuario: identidad?.usuario ?? 'publico', rol }, {
      eleccionCerrada: () => estado.faseConResultados() && Boolean(e.escrutinio),
      rolesPermitidos: publicados ? ['ADMIN_ELECTORAL', 'AUDITOR', 'JURADO', 'PUBLICO'] : ['ADMIN_ELECTORAL', 'AUDITOR'],
    });
    if (!e.escrutinio && estado.faseConResultados()) throw new HttpError(409, 'Esta elección no tiene escrutinio', 'SIN_ESCRUTINIO');
    let datos;
    try { datos = proxy.consultar(); } catch (error) {
      if (error instanceof ErrorAccesoResultados && error.codigo === 'ELECCION_ABIERTA') {
        throw new HttpError(403, 'Los resultados están disponibles después del escrutinio', 'RESULTADOS_NO_DISPONIBLES');
      }
      throw error;
    }
    const nombre = this.#nombres(e.id);
    const conNombres = (res) => Object.entries(res).map(([clave, votos]) => ({ clave, nombre: nombre(clave), votos })).sort((a, b) => b.votos - a.votos);
    const base = {
      eleccion: datos.eleccion, estado: e.estado, provisional: estado.faseConResultados() && !estado.resultadosPublicos(), huella: e.escrutinio_hash,
      generadoEn: datos.generadoEn, totalVotos: datos.totalVotos, totalMesas: datos.totalMesas,
      ganador: datos.ganador, ganadorNombre: datos.ganadorNombre, opciones: conNombres(datos.votosPorCandidato),
      votosPorCandidato: Object.fromEntries(conNombres(datos.votosPorCandidato).map((o) => [o.clave === VOTO_BLANCO ? VOTO_BLANCO : o.nombre, o.votos])),
      participacion: datos.participacion, habilitados: datos.habilitados, consistente: datos.consistente,
      porUnidad: datos.porUnidad.map((u) => ({ ...u, resultados: conNombres(u.resultados) })),
    };
    // Las actas por mesa (detalle del escrutinio) son para el administrador y el auditor
    if (rol === 'ADMIN_ELECTORAL' || rol === 'AUDITOR') base.actas = datos.actas.map((a) => ({ ...a, resultados: conNombres(a.resultados) }));
    return base;
  }

  /** Reporte con DECORATOR (solo para quien puede consultar los resultados). */
  reporte(eleccionId, opciones, identidad) {
    const { acciones } = this.elecciones.contextoOperador(eleccionId, identidad);
    exigir(acciones, 'generarReporte', 'generar reportes');
    const r = this.resultados(eleccionId, identidad);
    let reporte = new ReporteResultadosBase(r.eleccion, r.votosPorCandidato);
    if (opciones.encabezado === true) reporte = new EncabezadoInstitucional(reporte);
    const firmante = texto(opciones.firmante, 80);
    if (firmante) reporte = new PieConFirma(reporte, firmante);
    const marca = texto(opciones.marcaAgua, 30);
    if (marca) reporte = new MarcaAgua(reporte, marca);
    const notas = Array.isArray(opciones.observaciones) ? opciones.observaciones.slice(0, 10).map((o) => texto(o, 200)).filter(Boolean) : [];
    if (r.provisional) notas.unshift('RESULTADO PROVISIONAL: pendiente de publicación');
    if (notas.length) { const n = new NotasAlMargen(reporte); notas.forEach((o) => n.agregarObservacion(o)); reporte = n; }
    return { texto: reporte.generar(), descripcion: reporte.getDescripcion(), huellaEscrutinio: r.huella };
  }

  /** EN_ESCRUTINIO → PUBLICADA. Exige un escrutinio consistente. Aviso opcional por SMS simulado (Bridge). */
  publicar(eleccionId, { telefonoAviso } = {}, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion, acciones, ciclo } = this.elecciones.contextoOperador(eleccionId, identidad);
      exigir(acciones, 'publicar', 'publicar resultados');
      const esc = JSON.parse(eleccion.escrutinio);
      if (!esc.consistente) {
        throw new HttpError(409, 'El escrutinio tiene actas con diferencias entre votos, participación y comprobantes: no se puede publicar', 'ESCRUTINIO_INCONSISTENTE');
      }
      ciclo.transitar('publicar', { bd: this.bd, auditoria: this.auditoria, evento: 'Resultados publicados', contexto: { huella: eleccion.escrutinio_hash } });
      const aviso = telefonoAviso ? this.#avisar(eleccion, esc, telefonoAviso) : null;
      return { aviso };
    });
  }

  notificar(eleccionId, { telefonoAviso }, identidad) {
    const { eleccion, acciones } = this.elecciones.contextoOperador(eleccionId, identidad);
    exigir(acciones, 'notificarResultados', 'avisar los resultados');
    return { aviso: this.#avisar(eleccion, JSON.parse(eleccion.escrutinio), telefonoAviso) };
  }

  #avisar(eleccion, esc, telefonoEntrada) {
    const telefono = String(telefonoEntrada ?? '').replace(/[\s().-]/g, '');
    if (!RE_TELEFONO.test(telefono)) throw new HttpError(400, 'Teléfono del aviso: formato internacional (+57...)', 'CONTACTO_INVALIDO');
    return new NotificacionResultadoPublicado(new CanalSMSSimulado(this.bd, telefono))
      .enviar(`***${telefono.slice(-3)}`, { nombreEleccion: eleccion.nombre, totalVotos: esc.totalVotos });
  }
}

module.exports = { ServicioEscrutinio, MesaPersistida };
