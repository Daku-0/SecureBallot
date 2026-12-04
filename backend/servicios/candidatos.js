/**
 * Candidatos, listas u opciones del tarjetón de cada elección.
 * Se registran, modifican, reordenan y retiran mientras la elección es editable;
 * desde que se inicia quedan protegidos (también por triggers en la base).
 * Retirar no borra: la opción queda RETIRADA y fuera del tarjetón.
 */
const { EVENTOS, crearEvento } = require('../eventos/publicador-eventos');
const { HttpError } = require('../http-utils');
const { texto, requerido, enteroId, exigirEditable } = require('./comun');
const { exigir } = require('../dominio/permisos');

const publica = (o) => ({ id: o.id, posicion: o.posicion, nombre: o.nombre, lista: o.lista, descripcion: o.descripcion, estado: o.estado });

class ServicioCandidatos {
  constructor(bd, auditoria, elecciones, eventos) { this.bd = bd; this.auditoria = auditoria; this.elecciones = elecciones; this.eventos = eventos; }

  listar(eleccionId, { soloActivas = false } = {}) {
    return this.bd.prepare(`SELECT * FROM opciones WHERE eleccion_id = ? ${soloActivas ? "AND estado = 'ACTIVA'" : ''} ORDER BY estado, posicion, id`)
      .all(eleccionId).map(publica);
  }

  #editable(id, identidad) {
    const c = this.elecciones.contextoOperador(id, identidad);
    exigir(c.acciones, 'editarCandidatos', 'modificar los candidatos');
    exigirEditable(c.eleccion);
    return c;
  }

  #opcion(eleccionId, opcionId) {
    const o = this.bd.prepare('SELECT * FROM opciones WHERE id = ? AND eleccion_id = ?').get(enteroId(opcionId, 'Candidato'), eleccionId);
    if (!o) throw new HttpError(404, 'El candidato no existe en esta elección', 'CANDIDATO_INEXISTENTE');
    return o;
  }

  #datos(d, base = {}) {
    return {
      nombre: d.nombre !== undefined ? requerido(d.nombre, 'Nombre', { min: 2, max: 100 }) : base.nombre,
      lista: d.lista !== undefined ? texto(d.lista, 100) : (base.lista ?? ''),
      descripcion: d.descripcion !== undefined ? texto(d.descripcion, 300) : (base.descripcion ?? ''),
    };
  }

  #unico(fn) {
    try { return fn(); } catch (e) {
      if (/UNIQUE constraint failed/.test(e.message)) throw new HttpError(409, 'Ya hay un candidato con ese nombre en esta elección', 'NOMBRE_DUPLICADO');
      throw e;
    }
  }

  crear(id, datos, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion } = this.#editable(id, identidad);
      const d = this.#datos(datos);
      if (!d.nombre) throw new HttpError(400, 'Nombre: obligatorio', 'DATOS_INVALIDOS');
      const posicion = this.bd.prepare('SELECT IFNULL(MAX(posicion), 0) + 1 p FROM opciones WHERE eleccion_id = ?').get(eleccion.id).p;
      const r = this.#unico(() => this.bd.prepare('INSERT INTO opciones (eleccion_id, posicion, nombre, lista, descripcion) VALUES (?, ?, ?, ?, ?)')
        .run(eleccion.id, posicion, d.nombre, d.lista, d.descripcion));
      this.auditoria.registrar('INFO', 'Candidato registrado', { nombre: d.nombre, lista: d.lista, posicion });
      this.eventos.notificar(crearEvento(EVENTOS.CONFIGURACION_MODIFICADA, eleccion, { origen: 'candidatos' }));
      return Number(r.lastInsertRowid);
    });
  }

  editar(id, opcionId, datos, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion } = this.#editable(id, identidad);
      const o = this.#opcion(eleccion.id, opcionId);
      const d = this.#datos(datos, o);
      const cambios = Object.fromEntries(Object.entries(d).filter(([k, v]) => v !== o[k]).map(([k, v]) => [k, { antes: o[k], despues: v }]));
      if (!Object.keys(cambios).length) return;
      this.#unico(() => this.bd.prepare('UPDATE opciones SET nombre = ?, lista = ?, descripcion = ? WHERE id = ?').run(d.nombre, d.lista, d.descripcion, o.id));
      this.auditoria.registrar('INFO', 'Candidato modificado', { candidato: o.nombre, cambios });
      this.eventos.notificar(crearEvento(EVENTOS.CONFIGURACION_MODIFICADA, eleccion, { origen: 'candidatos' }));
    });
  }

  cambiarEstado(id, opcionId, estado, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion } = this.#editable(id, identidad);
      const o = this.#opcion(eleccion.id, opcionId);
      if (!['ACTIVA', 'RETIRADA'].includes(estado)) throw new HttpError(400, 'Estado no válido', 'DATOS_INVALIDOS');
      if (o.estado === estado) return;
      this.bd.prepare('UPDATE opciones SET estado = ? WHERE id = ?').run(estado, o.id);
      this.auditoria.registrar('INFO', estado === 'RETIRADA' ? 'Candidato retirado' : 'Candidato reactivado', { candidato: o.nombre });
      this.eventos.notificar(crearEvento(EVENTOS.CONFIGURACION_MODIFICADA, eleccion, { origen: 'candidatos' }));
    });
  }

  /** Nuevo orden del tarjetón: lista con TODOS los ids activos en el orden deseado. */
  reordenar(id, ids, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion } = this.#editable(id, identidad);
      const activas = this.bd.prepare("SELECT id FROM opciones WHERE eleccion_id = ? AND estado = 'ACTIVA'").all(eleccion.id).map((f) => f.id);
      const orden = Array.isArray(ids) ? ids.map(Number) : [];
      if (orden.length !== activas.length || new Set(orden).size !== orden.length || !orden.every((x) => activas.includes(x))) {
        throw new HttpError(400, 'El orden debe incluir exactamente una vez cada candidato activo', 'DATOS_INVALIDOS');
      }
      orden.forEach((oid, i) => this.bd.prepare('UPDATE opciones SET posicion = ? WHERE id = ?').run(i + 1, oid));
      this.auditoria.registrar('INFO', 'Orden del tarjeton modificado', { orden });
      this.eventos.notificar(crearEvento(EVENTOS.CONFIGURACION_MODIFICADA, eleccion, { origen: 'candidatos' }));
    });
  }
}

module.exports = { ServicioCandidatos };
