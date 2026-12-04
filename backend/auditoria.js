/**
 * Auditoría PERSISTENTE y encadenada.
 *
 * El LoggerCentralizado (Singleton, semana 3) es el punto único por el que
 * los patrones registran eventos (Facade, Proxy, Bridge...). Aquí se conecta
 * esa misma instancia a la base de datos: registrar(), obtenerHistorial() y
 * verificarIntegridad() pasan a trabajar sobre la tabla `auditoria`, sin
 * modificar el código del patrón.
 *
 *  - Una cadena de huellas SHA-256 por elección (y una de la plataforma).
 *  - La tabla solo admite INSERT (triggers): no hay edición ni borrado.
 *  - El contexto de la petición (elección y actor) viaja en AsyncLocalStorage,
 *    así los eventos que emiten los patrones quedan en la cadena correcta.
 */
const crypto = require('crypto');
const { AsyncLocalStorage } = require('async_hooks');
require('./config-entorno');
const { LoggerCentralizado } = require('../Semana03/singleton-votacion');

const SEMILLA = '0'.repeat(64);
const almacenContexto = new AsyncLocalStorage();

// Eventos internos de construcción que se emiten al armar estructuras en memoria
// (Composite, Flyweight) para consultar: no son actuaciones y no se auditan.
const EVENTOS_DE_CONSTRUCCION = new Set(['Elemento agregado a la jerarquia electoral', 'Flyweight de candidato creado']);

const huella = (entrada) => crypto.createHash('sha256').update(JSON.stringify(entrada)).digest('hex');

class Auditoria {
  constructor(bd) {
    this.bd = bd;
    this.ultima = {
      eleccion: bd.prepare('SELECT hash FROM auditoria WHERE eleccion_id = ? ORDER BY id DESC LIMIT 1'),
      plataforma: bd.prepare('SELECT hash FROM auditoria WHERE eleccion_id IS NULL ORDER BY id DESC LIMIT 1'),
    };
    this.insertar = bd.prepare(`INSERT INTO auditoria (eleccion_id, registrada_en, nivel, evento, actor, contexto, hash_anterior, hash)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  }

  /** Ejecuta fn con un contexto de auditoría (elección y actor). */
  static conContexto(contexto, fn) {
    const actual = almacenContexto.getStore() || {};
    return almacenContexto.run({ ...actual, ...contexto }, fn);
  }

  static contexto() { return almacenContexto.getStore() || {}; }

  registrar(nivel, evento, contexto = {}, { eleccionId } = {}) {
    if (EVENTOS_DE_CONSTRUCCION.has(evento)) return '';
    // Las lecturas anónimas de resultados ya publicados no son actuaciones: no se auditan (evita inflar la bitácora)
    if (evento === 'Consulta de resultados autorizada' && contexto?.rol === 'PUBLICO') return '';
    const ctx = Auditoria.contexto();
    const eleccion = eleccionId !== undefined ? eleccionId : (ctx.eleccionId ?? null);
    const fila = eleccion === null ? this.ultima.plataforma.get() : this.ultima.eleccion.get(eleccion);
    const entrada = {
      eleccionId: eleccion, registradaEn: new Date().toISOString(), nivel: String(nivel), evento: String(evento),
      actor: ctx.actor ?? null, contexto: contexto ?? {}, hashAnterior: fila ? fila.hash : SEMILLA,
    };
    entrada.hash = huella(entrada);
    this.insertar.run(eleccion, entrada.registradaEn, entrada.nivel, entrada.evento, entrada.actor,
      JSON.stringify(entrada.contexto), entrada.hashAnterior, entrada.hash);
    return entrada.hash;
  }

  #filas(eleccionId) {
    return eleccionId === null
      ? this.bd.prepare('SELECT * FROM auditoria WHERE eleccion_id IS NULL ORDER BY id')
      : this.bd.prepare('SELECT * FROM auditoria WHERE eleccion_id = ? ORDER BY id');
  }

  /** Recalcula la cadena completa de una elección (o de la plataforma con null). */
  verificar(eleccionId = null) {
    let previo = SEMILLA;
    let total = 0;
    const consulta = this.#filas(eleccionId);
    for (const f of (eleccionId === null ? consulta.iterate() : consulta.iterate(eleccionId))) {
      const entrada = {
        eleccionId: f.eleccion_id, registradaEn: f.registrada_en, nivel: f.nivel, evento: f.evento,
        actor: f.actor, contexto: JSON.parse(f.contexto), hashAnterior: f.hash_anterior,
      };
      if (f.hash_anterior !== previo || huella(entrada) !== f.hash) return { integra: false, total, primeraAlterada: f.id };
      previo = f.hash;
      total += 1;
    }
    return { integra: true, total };
  }

  /** Últimas entradas (más reciente primero). */
  listar(eleccionId, { limite = 100, desdeId } = {}) {
    const cond = eleccionId === null ? 'eleccion_id IS NULL' : 'eleccion_id = ?';
    const params = eleccionId === null ? [] : [eleccionId];
    const extra = desdeId ? ' AND id < ?' : '';
    if (desdeId) params.push(desdeId);
    return this.bd.prepare(`SELECT * FROM auditoria WHERE ${cond}${extra} ORDER BY id DESC LIMIT ?`).all(...params, limite)
      .map((f) => ({
        id: f.id, timestamp: f.registrada_en, nivel: f.nivel, mensaje: f.evento, actor: f.actor,
        contexto: JSON.parse(f.contexto), hash: f.hash, hashAnterior: f.hash_anterior,
      }));
  }

  /** Conecta el Singleton LoggerCentralizado a esta auditoría persistente. */
  conectarLogger() {
    const logger = LoggerCentralizado.obtenerInstancia();
    logger.registrar = (nivel, mensaje, contexto) => this.registrar(nivel, mensaje, contexto);
    logger.obtenerHistorial = () => this.listar(Auditoria.contexto().eleccionId ?? null, { limite: 1000 }).reverse();
    logger.verificarIntegridad = () => this.verificar(Auditoria.contexto().eleccionId ?? null).integra;
    return logger;
  }
}

module.exports = { Auditoria };
