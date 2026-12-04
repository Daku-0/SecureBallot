/**
 * Padrón electoral de cada elección (separado de las cuentas de operadores).
 *
 *  - Registro individual, edición, habilitar/deshabilitar y retiro mientras la elección es editable.
 *  - Importación masiva en dos pasos: validar (sin guardar nada) y confirmar.
 *  - Excepción definida con la elección en curso: inhabilitar, con justificación, a quien aún no votó.
 *  - La participación se consulta (votó / no votó, canal y mesa) sin revelar el sentido del voto:
 *    ese dato no existe asociado a la persona.
 */
const { EVENTOS, crearEvento } = require('../eventos/publicador-eventos');
const { HttpError } = require('../http-utils');
const { texto, enteroId, ahoraISO, exigirEditable, enMascara } = require('./comun');
const { exigir } = require('../dominio/permisos');
const { exigirJustificacion } = require('./elecciones');
const { ImportacionPadron } = require('../importacion/importacion-padron');

const RE_DOCUMENTO = /^[A-Za-z0-9-]{4,20}$/;
const RE_TELEFONO = /^\+\d{8,15}$/;

const normalizarTelefono = (t) => {
  const s = String(t ?? '').replace(/[\s().-]/g, '');
  return s === '' ? null : s;
};

class ServicioVotantes {
  constructor(bd, auditoria, elecciones, eventos) {
    this.bd = bd; this.auditoria = auditoria; this.elecciones = elecciones; this.eventos = eventos;
    // La validación de una fila y el índice de mesas siguen en el servicio: también los usan crear() y editar()
    this.importacion = new ImportacionPadron({
      bd, auditoria, elecciones, eventos,
      validarVotante: (fila, indice) => this.#validar(fila, indice),
      indiceMesas: (eleccionId) => this.#indiceMesas(eleccionId),
    });
  }

  #contexto(id, identidad, operacion, descripcion) {
    const c = this.elecciones.contextoOperador(id, identidad);
    exigir(c.acciones, operacion, descripcion);
    return c;
  }

  /** Índice de mesas presenciales por ruta completa y por nombre (si es único). */
  #indiceMesas(eleccionId) {
    const nodos = new Map(this.bd.prepare('SELECT id, padre_id, nombre FROM nodos WHERE eleccion_id = ?').all(eleccionId).map((n) => [n.id, n]));
    const porRuta = new Map(); const porNombre = new Map();
    for (const m of this.bd.prepare("SELECT id, nodo_id, nombre FROM mesas WHERE eleccion_id = ? AND canal = 'PRESENCIAL'").all(eleccionId)) {
      const r = [];
      for (let n = nodos.get(m.nodo_id); n; n = nodos.get(n.padre_id)) r.unshift(n.nombre);
      porRuta.set([...r, m.nombre].join(' > ').toLowerCase(), m.id);
      const clave = m.nombre.toLowerCase();
      porNombre.set(clave, porNombre.has(clave) ? null : m.id); // null = ambiguo
    }
    return { porRuta, porNombre };
  }

  /** Valida y normaliza una fila. Devuelve { datos, errores }. */
  #validar(fila, indice) {
    const errores = [];
    const documento = texto(String(fila?.documento ?? ''), 21).replace(/\s/g, '');
    const nombre = texto(fila?.nombre, 121);
    const telefono = normalizarTelefono(fila?.telefono);
    if (!RE_DOCUMENTO.test(documento)) errores.push('Documento: 4 a 20 letras, números o guiones');
    if (nombre.length < 3 || nombre.length > 120) errores.push('Nombre: 3 a 120 caracteres');
    if (telefono && !RE_TELEFONO.test(telefono)) errores.push('Teléfono: formato internacional, p. ej. +573001234567');
    let mesaId = null;
    const mesaTxt = texto(String(fila?.mesa ?? ''), 300);
    if (mesaTxt) {
      const clave = mesaTxt.split('>').map((p) => p.trim()).join(' > ').toLowerCase();
      if (indice.porRuta.has(clave)) mesaId = indice.porRuta.get(clave);
      else if (indice.porNombre.get(clave)) mesaId = indice.porNombre.get(clave);
      else errores.push(indice.porNombre.has(clave) && indice.porNombre.get(clave) === null
        ? `Mesa ambigua «${mesaTxt}»: usa la ruta completa (Unidad > ... > Mesa)` : `Mesa inexistente «${mesaTxt}»`);
    }
    return { datos: { documento, nombre, telefono, mesaId }, errores };
  }

  listar(id, { q = '', mesaId, participacion, pagina = 1, tamano = 50 } = {}, identidad) {
    const { eleccion } = this.#contexto(id, identidad, 'consultarPadron', 'consultar el padrón');
    const cond = ['v.eleccion_id = ?']; const p = [eleccion.id];
    const busqueda = texto(q, 60);
    if (busqueda) { cond.push('(v.documento LIKE ? OR v.nombre LIKE ?)'); p.push(`${busqueda}%`, `%${busqueda}%`); }
    if (mesaId === 'sin') cond.push('v.mesa_id IS NULL');
    else if (mesaId) { cond.push('v.mesa_id = ?'); p.push(enteroId(mesaId, 'Mesa')); }
    if (participacion === 'voto') cond.push('pa.votante_id IS NOT NULL');
    if (participacion === 'pendiente') cond.push('pa.votante_id IS NULL AND v.habilitado = 1');
    const t = Math.min(Math.max(Number(tamano) || 50, 1), 200);
    const pag = Math.max(Number(pagina) || 1, 1);
    const desde = 'FROM votantes v LEFT JOIN participacion pa ON pa.eleccion_id = v.eleccion_id AND pa.votante_id = v.id LEFT JOIN mesas m ON m.id = v.mesa_id';
    const total = this.bd.prepare(`SELECT COUNT(*) n ${desde} WHERE ${cond.join(' AND ')}`).get(...p).n;
    const filas = this.bd.prepare(`SELECT v.*, m.nombre AS mesa_nombre, pa.canal AS p_canal, pa.registrada_en AS p_en, pm.nombre AS p_mesa
      ${desde} LEFT JOIN mesas pm ON pm.id = pa.mesa_id WHERE ${cond.join(' AND ')} ORDER BY v.nombre, v.id LIMIT ? OFFSET ?`)
      .all(...p, t, (pag - 1) * t);
    return {
      total, pagina: pag, tamano: t,
      votantes: filas.map((v) => ({
        id: v.id, documento: v.documento, nombre: v.nombre, telefono: v.telefono, mesaId: v.mesa_id, mesa: v.mesa_nombre,
        habilitado: v.habilitado === 1,
        participacion: v.p_canal ? { voto: true, canal: v.p_canal, mesa: v.p_mesa, registradaEn: v.p_en } : { voto: false },
      })),
    };
  }

  resumenParticipacion(id, identidad) {
    const { eleccion } = this.#contexto(id, identidad, 'consultarParticipacion', 'consultar la participación');
    const habilitados = this.bd.prepare('SELECT COUNT(*) n FROM votantes WHERE eleccion_id = ? AND habilitado = 1').get(eleccion.id).n;
    const votaron = this.bd.prepare('SELECT COUNT(*) n FROM participacion WHERE eleccion_id = ?').get(eleccion.id).n;
    const porCanal = this.bd.prepare('SELECT canal, COUNT(*) n FROM participacion WHERE eleccion_id = ? GROUP BY canal').all(eleccion.id);
    const porMesa = this.bd.prepare(`SELECT m.id, m.nombre, m.canal, m.estado,
        (SELECT COUNT(*) FROM votantes v WHERE v.mesa_id = m.id AND v.habilitado = 1) asignados,
        (SELECT COUNT(*) FROM participacion p WHERE p.mesa_id = m.id) votaron
      FROM mesas m WHERE m.eleccion_id = ? ORDER BY m.canal DESC, m.nombre`).all(eleccion.id);
    return { habilitados, votaron, porcentaje: habilitados ? Math.round((votaron * 10000) / habilitados) / 100 : 0, porCanal, porMesa };
  }

  crear(id, datos, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion } = this.#contexto(id, identidad, 'editarPadron', 'modificar el padrón');
      exigirEditable(eleccion);
      const { datos: d, errores } = this.#validar(datos, this.#indiceMesas(eleccion.id));
      if (errores.length) throw new HttpError(400, errores.join('. '), 'DATOS_INVALIDOS');
      if (this.bd.prepare('SELECT 1 FROM votantes WHERE eleccion_id = ? AND documento = ?').get(eleccion.id, d.documento)) {
        throw new HttpError(409, 'Ese documento ya está en el padrón de esta elección', 'VOTANTE_DUPLICADO');
      }
      const ahora = ahoraISO();
      const r = this.bd.prepare('INSERT INTO votantes (eleccion_id, documento, nombre, telefono, mesa_id, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(eleccion.id, d.documento, d.nombre, d.telefono, d.mesaId, ahora, ahora);
      this.auditoria.registrar('INFO', 'Votante registrado', { documento: enMascara(d.documento) });
      this.eventos.notificar(crearEvento(EVENTOS.CONFIGURACION_MODIFICADA, eleccion, { origen: 'padron' }));
      return Number(r.lastInsertRowid);
    });
  }

  #votante(eleccionId, votanteId) {
    const v = this.bd.prepare('SELECT * FROM votantes WHERE id = ? AND eleccion_id = ?').get(enteroId(votanteId, 'Votante'), eleccionId);
    if (!v) throw new HttpError(404, 'El votante no existe en esta elección', 'VOTANTE_INEXISTENTE');
    return v;
  }

  editar(id, votanteId, datos, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion } = this.#contexto(id, identidad, 'editarPadron', 'modificar el padrón');
      exigirEditable(eleccion);
      const v = this.#votante(eleccion.id, votanteId);
      const indice = this.#indiceMesas(eleccion.id);
      const mezcla = {
        documento: datos.documento ?? v.documento, nombre: datos.nombre ?? v.nombre,
        telefono: datos.telefono !== undefined ? datos.telefono : v.telefono, mesa: '',
      };
      const { datos: d, errores } = this.#validar(mezcla, indice);
      if (errores.length) throw new HttpError(400, errores.join('. '), 'DATOS_INVALIDOS');
      let mesaId = v.mesa_id;
      if (datos.mesaId !== undefined) {
        mesaId = datos.mesaId === null || datos.mesaId === '' ? null : enteroId(datos.mesaId, 'Mesa');
        if (mesaId && !this.bd.prepare("SELECT 1 FROM mesas WHERE id = ? AND eleccion_id = ? AND canal = 'PRESENCIAL'").get(mesaId, eleccion.id)) {
          throw new HttpError(404, 'La mesa no existe en esta elección', 'MESA_INEXISTENTE');
        }
      }
      const habilitado = datos.habilitado !== undefined ? (datos.habilitado === true ? 1 : 0) : v.habilitado;
      if (d.documento !== v.documento && this.bd.prepare('SELECT 1 FROM votantes WHERE eleccion_id = ? AND documento = ? AND id <> ?').get(eleccion.id, d.documento, v.id)) {
        throw new HttpError(409, 'Ese documento ya está en el padrón de esta elección', 'VOTANTE_DUPLICADO');
      }
      this.bd.prepare('UPDATE votantes SET documento = ?, nombre = ?, telefono = ?, mesa_id = ?, habilitado = ?, actualizado_en = ? WHERE id = ?')
        .run(d.documento, d.nombre, d.telefono, mesaId, habilitado, ahoraISO(), v.id);
      const cambios = [];
      if (d.documento !== v.documento) cambios.push('documento');
      if (d.nombre !== v.nombre) cambios.push('nombre');
      if (d.telefono !== v.telefono) cambios.push('telefono');
      if (mesaId !== v.mesa_id) cambios.push('mesa');
      if (habilitado !== v.habilitado) cambios.push(habilitado ? 'habilitado' : 'deshabilitado');
      this.auditoria.registrar('INFO', 'Votante modificado', { documento: enMascara(v.documento), cambios });
      this.eventos.notificar(crearEvento(EVENTOS.CONFIGURACION_MODIFICADA, eleccion, { origen: 'padron' }));
    });
  }

  eliminar(id, votanteId, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion } = this.#contexto(id, identidad, 'editarPadron', 'modificar el padrón');
      exigirEditable(eleccion);
      const v = this.#votante(eleccion.id, votanteId);
      this.bd.prepare('DELETE FROM codigos_otp WHERE votante_id = ?').run(v.id);
      this.bd.prepare('DELETE FROM emisiones_otp WHERE votante_id = ?').run(v.id);
      this.bd.prepare('DELETE FROM votantes WHERE id = ?').run(v.id);
      this.auditoria.registrar('INFO', 'Votante retirado del padron', { documento: enMascara(v.documento) });
      this.eventos.notificar(crearEvento(EVENTOS.CONFIGURACION_MODIFICADA, eleccion, { origen: 'padron' }));
    });
  }

  /** Excepción con la elección en curso: inhabilitar a quien aún no votó, con justificación. */
  inhabilitarEnCurso(id, votanteId, justificacion, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion } = this.#contexto(id, identidad, 'inhabilitarVotante', 'inhabilitar votantes');
      const j = exigirJustificacion(justificacion);
      const v = this.#votante(eleccion.id, votanteId);
      if (this.bd.prepare('SELECT 1 FROM participacion WHERE votante_id = ?').get(v.id)) {
        throw new HttpError(409, 'Esta persona ya votó: su registro no se puede modificar', 'YA_VOTO');
      }
      if (v.habilitado === 0) return;
      this.bd.prepare('UPDATE votantes SET habilitado = 0, actualizado_en = ? WHERE id = ?').run(ahoraISO(), v.id);
      this.bd.prepare('DELETE FROM codigos_otp WHERE votante_id = ?').run(v.id);
      this.auditoria.registrar('WARN', 'Votante inhabilitado durante la eleccion', { documento: enMascara(v.documento), justificacion: j, excepcion: true });
    });
  }

  /**
   * Importación del padrón. Paso 1 (confirmar=false): valida todo y devuelve
   * el detalle por fila sin guardar. Paso 2 (confirmar=true): guarda solo si no
   * hay errores (o si se pide omitir las filas con error).
   *   actualizarExistentes: los documentos que ya están se actualizan; si no, se omiten.
   * TEMPLATE METHOD: el proceso lo fija ImportacionTabular.importar(); los pasos propios, ImportacionPadron.
   */
  importar(id, filas, { confirmar = false, actualizarExistentes = false, omitirErrores = false } = {}, identidad) {
    return this.importacion.importar(id, filas, { confirmar, actualizarExistentes, omitirErrores }, identidad);
  }
}

module.exports = { ServicioVotantes, RE_TELEFONO };
