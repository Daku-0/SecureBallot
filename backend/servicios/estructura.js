/**
 * Estructura electoral configurable: unidades de cualquier nivel (sin jerarquía
 * fija), puestos físicos, mesas presenciales y la urna virtual.
 */
const { EVENTOS, crearEvento } = require('../eventos/publicador-eventos');
const { HttpError } = require('../http-utils');
const { requerido, enteroId, exigirEditable } = require('./comun');
const { exigir } = require('../dominio/permisos');
const { usaPresencial } = require('../dominio/ciclo-vida');
const { ImportacionEstructura } = require('../importacion/importacion-estructura');

const MAX_MESAS_POR_LOTE = 500;

class ServicioEstructura {
  constructor(bd, auditoria, elecciones, eventos) {
    this.bd = bd; this.auditoria = auditoria; this.elecciones = elecciones; this.eventos = eventos;
    this.importacion = new ImportacionEstructura({ bd, auditoria, elecciones, eventos, maxMesasPorLote: MAX_MESAS_POR_LOTE });
  }

  #editable(id, identidad) {
    const c = this.elecciones.contextoOperador(id, identidad);
    exigir(c.acciones, 'editarEstructura', 'modificar la estructura');
    exigirEditable(c.eleccion);
    return c;
  }

  #nodo(eleccionId, nodoId) {
    if (nodoId === null || nodoId === undefined || nodoId === '') return null;
    const n = this.bd.prepare('SELECT * FROM nodos WHERE id = ? AND eleccion_id = ?').get(enteroId(nodoId, 'Unidad'), eleccionId);
    if (!n) throw new HttpError(404, 'La unidad no existe en esta elección', 'NODO_INEXISTENTE');
    return n;
  }

  #mesa(eleccionId, mesaId) {
    const m = this.bd.prepare('SELECT * FROM mesas WHERE id = ? AND eleccion_id = ?').get(enteroId(mesaId, 'Mesa'), eleccionId);
    if (!m) throw new HttpError(404, 'La mesa no existe en esta elección', 'MESA_INEXISTENTE');
    return m;
  }

  #unico(fn) {
    try { return fn(); } catch (e) {
      if (/UNIQUE constraint failed/.test(e.message)) throw new HttpError(409, 'Ya existe un elemento con ese nombre en el mismo lugar', 'NOMBRE_DUPLICADO');
      throw e;
    }
  }

  /**
   * Árbol completo: unidades con sus hijos y mesas. Para cada mesa: estado, jurados
   * vigentes y votantes asignados (no votos).
   */
  arbol(eleccionId) {
    const nodos = this.bd.prepare('SELECT id, padre_id, nombre, nivel, es_puesto FROM nodos WHERE eleccion_id = ? ORDER BY nombre').all(eleccionId);
    const mesas = this.bd.prepare(`SELECT m.id, m.nodo_id, m.nombre, m.canal, m.estado, m.cerrada_en,
        (SELECT COUNT(*) FROM asignaciones a WHERE a.mesa_id = m.id AND a.rol = 'JURADO' AND a.hasta IS NULL) AS jurados,
        (SELECT COUNT(*) FROM votantes v WHERE v.mesa_id = m.id AND v.habilitado = 1) AS votantes
      FROM mesas m WHERE m.eleccion_id = ? ORDER BY m.canal DESC, m.nombre`).all(eleccionId);
    const porId = new Map(nodos.map((n) => [n.id, { tipo: 'unidad', id: n.id, nombre: n.nombre, nivel: n.nivel, esPuesto: n.es_puesto === 1, hijos: [] }]));
    const raiz = { tipo: 'raiz', hijos: [] };
    for (const n of nodos) (n.padre_id ? porId.get(n.padre_id) : raiz).hijos.push(porId.get(n.id));
    for (const m of mesas) {
      const hoja = { tipo: 'mesa', id: m.id, nombre: m.nombre, canal: m.canal, virtual: m.canal === 'VIRTUAL', cerrada: m.estado === 'CERRADA', cerradaEn: m.cerrada_en, jurados: m.jurados, votantes: m.votantes };
      (m.nodo_id ? porId.get(m.nodo_id) : raiz).hijos.push(hoja);
    }
    return raiz;
  }

  /** Lista plana de mesas con su ruta (para selectores e importación). */
  mesas(eleccionId) {
    const nodos = new Map(this.bd.prepare('SELECT id, padre_id, nombre FROM nodos WHERE eleccion_id = ?').all(eleccionId).map((n) => [n.id, n]));
    const ruta = (id) => { const r = []; for (let n = nodos.get(id); n; n = nodos.get(n.padre_id)) r.unshift(n.nombre); return r; };
    return this.bd.prepare(`SELECT m.*, (SELECT COUNT(*) FROM asignaciones a WHERE a.mesa_id = m.id AND a.rol = 'JURADO' AND a.hasta IS NULL) jurados
      FROM mesas m WHERE m.eleccion_id = ? ORDER BY m.canal DESC, m.id`).all(eleccionId)
      .map((m) => {
        const r = m.nodo_id ? ruta(m.nodo_id) : [];
        return { id: m.id, nombre: m.nombre, canal: m.canal, virtual: m.canal === 'VIRTUAL', cerrada: m.estado === 'CERRADA', ruta: r, rutaTexto: [...r, m.nombre].join(' > '), jurados: m.jurados };
      });
  }

  crearNodo(id, { padreId, nombre, nivel, esPuesto }, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion } = this.#editable(id, identidad);
      const padre = this.#nodo(eleccion.id, padreId);
      const n = requerido(nombre, 'Nombre', { max: 80 });
      const v = requerido(nivel, 'Nivel', { max: 40 });
      const r = this.#unico(() => this.bd.prepare('INSERT INTO nodos (eleccion_id, padre_id, nombre, nivel, es_puesto) VALUES (?, ?, ?, ?, ?)')
        .run(eleccion.id, padre ? padre.id : null, n, v, esPuesto === true ? 1 : 0));
      this.auditoria.registrar('INFO', 'Unidad electoral creada', { nombre: n, nivel: v, padre: padre?.nombre ?? null, esPuesto: esPuesto === true });
      this.eventos.notificar(crearEvento(EVENTOS.CONFIGURACION_MODIFICADA, eleccion, { origen: 'estructura' }));
      return Number(r.lastInsertRowid);
    });
  }

  editarNodo(id, nodoId, { nombre, nivel, esPuesto, padreId }, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion } = this.#editable(id, identidad);
      const nodo = this.#nodo(eleccion.id, nodoId);
      const cambios = {};
      if (nombre !== undefined) cambios.nombre = requerido(nombre, 'Nombre', { max: 80 });
      if (nivel !== undefined) cambios.nivel = requerido(nivel, 'Nivel', { max: 40 });
      if (esPuesto !== undefined) cambios.es_puesto = esPuesto === true ? 1 : 0;
      if (padreId !== undefined) {
        const padre = this.#nodo(eleccion.id, padreId);
        // Sin ciclos: el nuevo padre no puede ser el nodo ni un descendiente suyo
        for (let p = padre; p; p = p.padre_id ? this.#nodo(eleccion.id, p.padre_id) : null) {
          if (p.id === nodo.id) throw new HttpError(400, 'Una unidad no puede quedar dentro de sí misma', 'ESTRUCTURA_INVALIDA');
        }
        cambios.padre_id = padre ? padre.id : null;
      }
      const cols = Object.keys(cambios);
      if (!cols.length) return;
      this.#unico(() => this.bd.prepare(`UPDATE nodos SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((c) => cambios[c]), nodo.id));
      this.auditoria.registrar('INFO', 'Unidad electoral modificada', { unidad: nodo.nombre, cambios });
      this.eventos.notificar(crearEvento(EVENTOS.CONFIGURACION_MODIFICADA, eleccion, { origen: 'estructura' }));
    });
  }

  eliminarNodo(id, nodoId, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion } = this.#editable(id, identidad);
      const nodo = this.#nodo(eleccion.id, nodoId);
      const hijos = this.bd.prepare('SELECT COUNT(*) n FROM nodos WHERE padre_id = ?').get(nodo.id).n
        + this.bd.prepare('SELECT COUNT(*) n FROM mesas WHERE nodo_id = ?').get(nodo.id).n;
      if (hijos > 0) throw new HttpError(409, 'La unidad tiene subdivisiones o mesas: elimínalas o muévelas primero', 'NODO_NO_VACIO');
      this.bd.prepare('DELETE FROM nodos WHERE id = ?').run(nodo.id);
      this.auditoria.registrar('INFO', 'Unidad electoral eliminada', { unidad: nodo.nombre, nivel: nodo.nivel });
      this.eventos.notificar(crearEvento(EVENTOS.CONFIGURACION_MODIFICADA, eleccion, { origen: 'estructura' }));
    });
  }

  /**
   * Crea mesas presenciales en una unidad (o en la raíz). Acepta una lista de
   * nombres o una cantidad con prefijo y número inicial (lote de hasta 500).
   */
  crearMesas(id, { nodoId, nombres, cantidad, prefijo = 'Mesa', desde = 1 }, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion } = this.#editable(id, identidad);
      if (!usaPresencial(eleccion.modalidad)) throw new HttpError(409, 'La modalidad de la elección es virtual: no admite mesas presenciales', 'MODALIDAD_INCOMPATIBLE');
      const nodo = this.#nodo(eleccion.id, nodoId);
      let lista;
      if (Array.isArray(nombres)) lista = nombres.map((n) => requerido(n, 'Nombre de mesa', { max: 60 }));
      else {
        const n = Number(cantidad); const d = Number(desde);
        if (!Number.isInteger(n) || n < 1 || n > MAX_MESAS_POR_LOTE) throw new HttpError(400, `Cantidad de mesas: de 1 a ${MAX_MESAS_POR_LOTE}`, 'DATOS_INVALIDOS');
        if (!Number.isInteger(d) || d < 0) throw new HttpError(400, 'Número inicial no válido', 'DATOS_INVALIDOS');
        const p = requerido(prefijo, 'Prefijo', { max: 40 });
        lista = Array.from({ length: n }, (_, i) => `${p} ${d + i}`);
      }
      if (lista.length === 0 || lista.length > MAX_MESAS_POR_LOTE) throw new HttpError(400, `De 1 a ${MAX_MESAS_POR_LOTE} mesas por lote`, 'DATOS_INVALIDOS');
      if (new Set(lista).size !== lista.length) throw new HttpError(400, 'Hay nombres de mesa repetidos', 'NOMBRE_DUPLICADO');
      const ins = this.bd.prepare("INSERT INTO mesas (eleccion_id, nodo_id, nombre, canal) VALUES (?, ?, ?, 'PRESENCIAL')");
      const ids = this.#unico(() => lista.map((n) => Number(ins.run(eleccion.id, nodo ? nodo.id : null, n).lastInsertRowid)));
      this.auditoria.registrar('INFO', 'Mesas creadas', { unidad: nodo?.nombre ?? '(raíz)', cantidad: lista.length, primera: lista[0], ultima: lista.at(-1) });
      this.eventos.notificar(crearEvento(EVENTOS.CONFIGURACION_MODIFICADA, eleccion, { origen: 'estructura' }));
      return ids;
    });
  }

  editarMesa(id, mesaId, { nombre, nodoId }, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion } = this.#editable(id, identidad);
      const mesa = this.#mesa(eleccion.id, mesaId);
      if (mesa.canal === 'VIRTUAL') throw new HttpError(409, 'La urna virtual se gestiona con la modalidad de la elección', 'OPERACION_NO_PERMITIDA');
      const cambios = {};
      if (nombre !== undefined) cambios.nombre = requerido(nombre, 'Nombre de mesa', { max: 60 });
      if (nodoId !== undefined) cambios.nodo_id = this.#nodo(eleccion.id, nodoId)?.id ?? null;
      const cols = Object.keys(cambios);
      if (!cols.length) return;
      this.#unico(() => this.bd.prepare(`UPDATE mesas SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((c) => cambios[c]), mesa.id));
      this.auditoria.registrar('INFO', 'Mesa modificada', { mesa: mesa.nombre, cambios });
      this.eventos.notificar(crearEvento(EVENTOS.CONFIGURACION_MODIFICADA, eleccion, { origen: 'estructura' }));
    });
  }

  eliminarMesa(id, mesaId, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion } = this.#editable(id, identidad);
      const mesa = this.#mesa(eleccion.id, mesaId);
      if (mesa.canal === 'VIRTUAL') throw new HttpError(409, 'La urna virtual se gestiona con la modalidad de la elección', 'OPERACION_NO_PERMITIDA');
      const jurados = this.bd.prepare('SELECT COUNT(*) n FROM asignaciones WHERE mesa_id = ?').get(mesa.id).n;
      const votantes = this.bd.prepare('SELECT COUNT(*) n FROM votantes WHERE mesa_id = ?').get(mesa.id).n;
      // Antes de iniciar: se quitan las asignaciones de jurado de esa mesa y los votantes quedan sin mesa
      this.bd.prepare('DELETE FROM asignaciones WHERE mesa_id = ?').run(mesa.id);
      this.bd.prepare('DELETE FROM mesas WHERE id = ?').run(mesa.id);
      this.auditoria.registrar('INFO', 'Mesa eliminada', { mesa: mesa.nombre, juradosRetirados: jurados, votantesSinMesa: votantes });
      this.eventos.notificar(crearEvento(EVENTOS.CONFIGURACION_MODIFICADA, eleccion, { origen: 'estructura' }));
    });
  }

  /**
   * Importación de estructura: filas { ruta: 'Nivel:Nombre > Nivel:Nombre', mesas: número o 'A;B;C' }.
   * El último nivel de la ruta se marca como puesto físico. Valida todo antes de guardar.
   * TEMPLATE METHOD: el proceso lo fija ImportacionTabular.importar(); los pasos propios, ImportacionEstructura.
   */
  importar(id, filas, { confirmar = false } = {}, identidad) {
    return this.importacion.importar(id, filas, { confirmar }, identidad);
  }
}

module.exports = { ServicioEstructura };
