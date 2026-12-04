/**
 * Patrón Template Method: proceso común de importación tabular
 * (backend/importacion/importacion-tabular.js, importacion-padron.js, importacion-estructura.js).
 */
process.env.SB_ADMIN_CLAVE = 'ClaveInicial2026';
const { abrirBaseDatos } = require('../bd/conexion');
const { crearServicios } = require('../app');
const { Auditoria } = require('../auditoria');
const { HttpError } = require('../http-utils');
const { texto, ahoraISO, exigirEditable } = require('../servicios/comun');
const { exigir } = require('../dominio/permisos');
const { usaPresencial } = require('../dominio/ciclo-vida');
const { EVENTOS, crearEvento } = require('../eventos/publicador-eventos');
const { ImportacionTabular } = require('../importacion/importacion-tabular');
const { ImportacionPadron } = require('../importacion/importacion-padron');
const { ImportacionEstructura } = require('../importacion/importacion-estructura');

// ------------------------------------------------------------------------------------------------
// Implementación ANTERIOR (copiada de backend/servicios/votantes.js y estructura.js antes del patrón).
// Los métodos privados #contexto, #editable, #indiceMesas y #validar se copian como funciones.
const RE_DOCUMENTO = /^[A-Za-z0-9-]{4,20}$/;
const RE_TELEFONO = /^\+\d{8,15}$/;
const MAX_FILAS_IMPORTACION = 50000;
const MAX_MESAS_POR_LOTE = 500;
const normalizarTelefono = (t) => { const s = String(t ?? '').replace(/[\s().-]/g, ''); return s === '' ? null : s; };

function indiceMesasAntes(bd, eleccionId) {
  const nodos = new Map(bd.prepare('SELECT id, padre_id, nombre FROM nodos WHERE eleccion_id = ?').all(eleccionId).map((n) => [n.id, n]));
  const porRuta = new Map(); const porNombre = new Map();
  for (const m of bd.prepare("SELECT id, nodo_id, nombre FROM mesas WHERE eleccion_id = ? AND canal = 'PRESENCIAL'").all(eleccionId)) {
    const r = [];
    for (let n = nodos.get(m.nodo_id); n; n = nodos.get(n.padre_id)) r.unshift(n.nombre);
    porRuta.set([...r, m.nombre].join(' > ').toLowerCase(), m.id);
    const clave = m.nombre.toLowerCase();
    porNombre.set(clave, porNombre.has(clave) ? null : m.id);
  }
  return { porRuta, porNombre };
}
function validarAntes(fila, indice) {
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

function importarPadronAntes(s, bd, id, filas, { confirmar = false, actualizarExistentes = false, omitirErrores = false } = {}, identidad) {
  return bd.transaccion(() => {
    const c = s.elecciones.contextoOperador(id, identidad);
    exigir(c.acciones, 'editarPadron', 'modificar el padrón');
    const { eleccion } = c;
    exigirEditable(eleccion);
    if (!Array.isArray(filas) || filas.length === 0) throw new HttpError(400, 'El archivo no tiene filas', 'DATOS_INVALIDOS');
    if (filas.length > MAX_FILAS_IMPORTACION) throw new HttpError(413, `Máximo ${MAX_FILAS_IMPORTACION} filas por importación`, 'CUERPO_GRANDE');
    const indice = indiceMesasAntes(bd, eleccion.id);
    const existentes = new Map(bd.prepare('SELECT id, documento FROM votantes WHERE eleccion_id = ?').all(eleccion.id).map((f) => [f.documento, f.id]));
    const vistos = new Map();
    const detalle = filas.map((fila, i) => {
      const { datos, errores } = validarAntes(fila, indice);
      if (datos.documento && vistos.has(datos.documento)) errores.push(`Documento repetido en el archivo (fila ${vistos.get(datos.documento)})`);
      else if (datos.documento) vistos.set(datos.documento, i + 1);
      const existe = existentes.get(datos.documento);
      const accion = errores.length ? 'ERROR' : existe ? (actualizarExistentes ? 'ACTUALIZAR' : 'OMITIR') : 'NUEVO';
      return { fila: i + 1, documento: datos.documento, nombre: datos.nombre, accion, errores, datos, existe };
    });
    const cuenta = (a) => detalle.filter((d) => d.accion === a).length;
    const resumen = { total: filas.length, nuevos: cuenta('NUEVO'), actualizar: cuenta('ACTUALIZAR'), omitir: cuenta('OMITIR'), errores: cuenta('ERROR') };
    const respuesta = {
      ...resumen,
      filasConError: detalle.filter((d) => d.accion === 'ERROR').slice(0, 500).map(({ fila, documento, nombre, errores }) => ({ fila, documento, nombre, errores })),
      muestra: detalle.filter((d) => d.accion !== 'ERROR').slice(0, 20).map(({ fila, documento, nombre, accion }) => ({ fila, documento, nombre, accion })),
      confirmada: false,
    };
    if (!confirmar) return respuesta;
    if (resumen.errores && !omitirErrores) throw new HttpError(422, `Hay ${resumen.errores} fila(s) con errores: corrígelas u omítelas`, 'IMPORTACION_CON_ERRORES');
    const ahora = ahoraISO();
    const ins = bd.prepare('INSERT INTO votantes (eleccion_id, documento, nombre, telefono, mesa_id, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const upd = bd.prepare('UPDATE votantes SET nombre = ?, telefono = ?, mesa_id = ?, actualizado_en = ? WHERE id = ?');
    for (const d of detalle) {
      if (d.accion === 'NUEVO') ins.run(eleccion.id, d.datos.documento, d.datos.nombre, d.datos.telefono, d.datos.mesaId, ahora, ahora);
      if (d.accion === 'ACTUALIZAR') upd.run(d.datos.nombre, d.datos.telefono, d.datos.mesaId, ahora, d.existe);
    }
    s.auditoria.registrar('INFO', 'Padron importado', resumen);
    s.eventos.notificar(crearEvento(EVENTOS.CONFIGURACION_MODIFICADA, eleccion, { origen: 'padron' }));
    return { ...respuesta, confirmada: true };
  });
}

function importarEstructuraAntes(s, bd, id, filas, { confirmar = false } = {}, identidad) {
  return bd.transaccion(() => {
    const c = s.elecciones.contextoOperador(id, identidad);
    exigir(c.acciones, 'editarEstructura', 'modificar la estructura');
    exigirEditable(c.eleccion);
    const { eleccion } = c;
    if (!usaPresencial(eleccion.modalidad)) throw new HttpError(409, 'La modalidad de la elección es virtual: no admite mesas presenciales', 'MODALIDAD_INCOMPATIBLE');
    if (!Array.isArray(filas) || filas.length === 0 || filas.length > 20000) throw new HttpError(400, 'Envía entre 1 y 20000 filas', 'DATOS_INVALIDOS');
    const errores = [];
    const plan = [];
    filas.forEach((f, i) => {
      const pasos = texto(f?.ruta, 500).split('>').map((p) => p.trim()).filter(Boolean).map((p) => {
        const [nivel, ...resto] = p.split(':');
        return resto.length ? { nivel: texto(nivel, 40), nombre: texto(resto.join(':'), 80) } : { nivel: 'Unidad', nombre: texto(nivel, 80) };
      });
      const mesasTxt = String(f?.mesas ?? '').trim();
      const mesas = /^\d+$/.test(mesasTxt) ? Array.from({ length: Number(mesasTxt) }, (_, k) => `Mesa ${k + 1}`)
        : mesasTxt.split(';').map((m) => texto(m, 60)).filter(Boolean);
      if (pasos.length === 0 || pasos.some((p) => !p.nombre || !p.nivel)) errores.push({ fila: i + 1, error: 'Ruta vacía o mal formada' });
      else if (mesas.length === 0 || mesas.length > MAX_MESAS_POR_LOTE) errores.push({ fila: i + 1, error: `Indica de 1 a ${MAX_MESAS_POR_LOTE} mesas` });
      else plan.push({ pasos, mesas });
    });
    const resumen = { filas: filas.length, validas: plan.length, errores, mesas: plan.reduce((t, p) => t + p.mesas.length, 0) };
    if (!confirmar || errores.length) return { ...resumen, confirmada: false };
    const buscar = bd.prepare('SELECT id FROM nodos WHERE eleccion_id = ? AND IFNULL(padre_id, 0) = ? AND nombre = ?');
    const insNodo = bd.prepare('INSERT INTO nodos (eleccion_id, padre_id, nombre, nivel, es_puesto) VALUES (?, ?, ?, ?, ?)');
    const insMesa = bd.prepare("INSERT OR IGNORE INTO mesas (eleccion_id, nodo_id, nombre, canal) VALUES (?, ?, ?, 'PRESENCIAL')");
    let creadas = 0;
    for (const { pasos, mesas } of plan) {
      let padre = null;
      pasos.forEach((p, k) => {
        const existente = buscar.get(eleccion.id, padre ?? 0, p.nombre);
        padre = existente ? existente.id : Number(insNodo.run(eleccion.id, padre, p.nombre, p.nivel, k === pasos.length - 1 ? 1 : 0).lastInsertRowid);
      });
      for (const m of mesas) creadas += Number(insMesa.run(eleccion.id, padre, m).changes);
    }
    s.auditoria.registrar('INFO', 'Estructura importada', { filas: filas.length, mesasCreadas: creadas });
    s.eventos.notificar(crearEvento(EVENTOS.CONFIGURACION_MODIFICADA, eleccion, { origen: 'estructura' }));
    return { ...resumen, mesasCreadas: creadas, confirmada: true };
  });
}

// ------------------------------------------------------------------------------------------------
const admin = { operadorId: 1, usuario: 'admin', adminPlataforma: true };

/** Entorno idéntico: elecciones 1 (mixta, editable), 2 (virtual), 3 (en curso), operador sin rol. */
function crearEntorno() {
  const bd = abrirBaseDatos(':memory:');
  const s = crearServicios(bd);
  s.operadores.asegurarAdministradorInicial();
  const sinRol = s.operadores.crear({ usuario: 'sin.rol', nombre: 'Sin Rol', contrasena: 'Temporal2026x' });
  const jurado = s.operadores.crear({ usuario: 'jurado.t', nombre: 'Jurado T', contrasena: 'Temporal2026x' });
  const fechas = { fechaApertura: new Date(Date.now() - 3600000).toISOString(), fechaCierre: new Date(Date.now() + 3600000).toISOString() };
  const mixta = s.elecciones.crear({ nombre: 'Mixta', tipo: 'OTRA', modalidad: 'MIXTA', ...fechas }, admin);
  const virtual = s.elecciones.crear({ nombre: 'Virtual', tipo: 'OTRA', modalidad: 'VIRTUAL', ...fechas }, admin);
  const enCurso = s.elecciones.crear({ nombre: 'En curso', tipo: 'OTRA', modalidad: 'MIXTA', ...fechas }, admin);
  Auditoria.conContexto({ eleccionId: enCurso, actor: 'admin' }, () => {
    const [m] = s.estructura.crearMesas(enCurso, { cantidad: 1 }, admin);
    s.candidatos.crear(enCurso, { nombre: 'Opción' }, admin);
    s.votantes.crear(enCurso, { documento: '5001', nombre: 'Votante Uno', mesa: 'Mesa 1' }, admin);
    s.personal.asignar(enCurso, { operadorId: jurado.id, rol: 'JURADO', mesaId: m }, admin);
    s.elecciones.marcarConfigurada(enCurso, admin);
    s.elecciones.iniciar(enCurso, admin);
  });
  // Espía (sin modificar Observer): registra cada notificación tal como llega al publicador
  const notificaciones = [];
  const original = s.eventos.notificar.bind(s.eventos);
  s.eventos.notificar = (evento) => { notificaciones.push({ tipo: evento.tipo, eleccion: evento.eleccion.id, datos: { ...evento.datos } }); return original(evento); };
  return { bd, s, mixta, virtual, enCurso, sinRol: { operadorId: sinRol.id, usuario: 'sin.rol' }, notificaciones };
}

function resultado(fn) {
  try { return { ok: fn() }; } catch (e) {
    if (!(e instanceof HttpError)) throw e;
    return { error: { status: e.status, codigo: e.codigo, mensaje: e.message } };
  }
}
const sinMarcas = (fila) => Object.fromEntries(Object.entries(fila).filter(([k]) => !/hash|fecha|^en$|_en$/.test(k)));
const foto = (bd) => ({
  votantes: bd.prepare('SELECT * FROM votantes ORDER BY id').all().map(sinMarcas),
  nodos: bd.prepare('SELECT * FROM nodos ORDER BY id').all(),
  mesas: bd.prepare('SELECT * FROM mesas ORDER BY id').all(),
  elecciones: bd.prepare('SELECT id, estado FROM elecciones ORDER BY id').all(),
  auditoria: bd.prepare('SELECT * FROM auditoria ORDER BY id').all().map(sinMarcas),
});

describe('Mecánica del método plantilla', () => {
  const deps = () => { const { bd, s } = crearEntorno(); return { bd, s, base: { bd, auditoria: s.auditoria, elecciones: s.elecciones, eventos: s.eventos } }; };

  /** Subclase espía: registra el orden de los pasos. */
  class ImportacionEspia extends ImportacionTabular {
    constructor(dependencias, pasos) { super(dependencias); this.pasos = pasos; }
    permiso() { this.pasos.push('permiso'); return { operacion: 'editarPadron', descripcion: 'probar' }; }
    verificarEleccion(e) { this.pasos.push('verificarEleccion'); super.verificarEleccion(e); }
    validarLote() { this.pasos.push('validarLote'); }
    prepararAnalisis(e, o) { this.pasos.push('prepararAnalisis'); return super.prepararAnalisis(e, o); }
    validarFila(f, i) { this.pasos.push(`validarFila:${i}`); return f; }
    armarResumen(detalle) { this.pasos.push('armarResumen'); return { filas: detalle.length }; }
    admiteGuardar() { this.pasos.push('admiteGuardar'); return true; }
    guardar() { this.pasos.push('guardar'); return { guardadas: 2 }; }
    mensajeAuditoria() { this.pasos.push('mensajeAuditoria'); return 'Importacion de prueba'; }
    datosAuditoria(r) { this.pasos.push('datosAuditoria'); return { filas: r.filas.length }; }
    origen() { this.pasos.push('origen'); return 'prueba'; }
  }

  test('importar() ejecuta los pasos en orden fijo y arma el resultado', () => {
    const { s, base } = deps();
    const pasos = [];
    const imp = new ImportacionEspia(base, pasos);
    const notificar = jest.spyOn(s.eventos, 'notificar');
    const r = Auditoria.conContexto({ eleccionId: 1 }, () => imp.importar(1, [{}, {}], { confirmar: true }, admin));
    expect(pasos).toEqual(['permiso', 'verificarEleccion', 'validarLote', 'prepararAnalisis', 'validarFila:0', 'validarFila:1', 'armarResumen',
      'admiteGuardar', 'guardar', 'mensajeAuditoria', 'datosAuditoria', 'origen']);
    expect(r).toEqual({ filas: 2, guardadas: 2, confirmada: true });
    expect(notificar).toHaveBeenCalledTimes(1);
    expect(notificar.mock.calls[0][0]).toMatchObject({ tipo: EVENTOS.CONFIGURACION_MODIFICADA, datos: { origen: 'prueba' } });
  });

  test('la vista previa no guarda, no audita ni notifica', () => {
    const { bd, s, base } = deps();
    const pasos = [];
    const imp = new ImportacionEspia(base, pasos);
    const notificar = jest.spyOn(s.eventos, 'notificar');
    const auditoriaAntes = bd.prepare('SELECT COUNT(*) n FROM auditoria').get().n;
    expect(imp.importar(1, [{}], {}, admin)).toEqual({ filas: 1, confirmada: false });
    expect(pasos).not.toContain('guardar');
    expect(pasos).not.toContain('mensajeAuditoria');
    expect(notificar).not.toHaveBeenCalled();
    expect(bd.prepare('SELECT COUNT(*) n FROM auditoria').get().n).toBe(auditoriaAntes);
  });

  test('si admiteGuardar() lo rechaza, se devuelve la vista previa sin guardar', () => {
    const { base } = deps();
    const pasos = [];
    class NoAdmite extends ImportacionEspia { admiteGuardar() { return false; } }
    expect(new NoAdmite(base, pasos).importar(1, [{}], { confirmar: true }, admin)).toEqual({ filas: 1, confirmada: false });
    expect(pasos).not.toContain('guardar');
  });

  test('autorizar(): primero el permiso y después la elección editable (defensa en profundidad conservada)', () => {
    const { base } = deps();
    const contexto = (estado, acciones) => ({ contextoOperador: () => ({ eleccion: { id: 1, estado, modalidad: 'MIXTA' }, acciones }) });
    const imp = (elecciones) => new ImportacionEstructura({ ...base, elecciones, maxMesasPorLote: 500 });
    // Sin permiso y no editable: gana el permiso
    expect(resultado(() => imp(contexto('EN_CURSO', [])).importar(1, [], {}, admin)).error).toMatchObject({ status: 403, codigo: 'OPERACION_NO_PERMITIDA' });
    // Con permiso pero no editable: la elección bloqueada
    expect(resultado(() => imp(contexto('EN_CURSO', ['editarEstructura'])).importar(1, [], {}, admin)).error)
      .toEqual({ status: 409, codigo: 'ELECCION_BLOQUEADA', mensaje: 'La elección ya se inició: esta información está protegida contra cambios' });
  });

  test('la clase abstracta no se instancia y los pasos abstractos exigen implementación', () => {
    const { base } = deps();
    expect(() => new ImportacionTabular(base)).toThrow(/abstracta/);
    class Incompleta extends ImportacionTabular { permiso() { return { operacion: 'editarPadron', descripcion: 'x' }; } }
    expect(() => new Incompleta(base).importar(1, [{}], {}, admin)).toThrow('validarLote() debe implementarse en la subclase');
  });

  test('ninguna subclase, en ningún nivel de la jerarquía, puede redefinir el método plantilla', () => {
    const { base } = deps();
    class Redefine extends ImportacionEspia { importar() { return 'otro proceso'; } }
    expect(() => new Redefine(base, [])).toThrow('Redefine no puede redefinir importar(): es el método plantilla');
    class Intermedia extends ImportacionEstructura { importar() { return null; } }
    class Nieta extends Intermedia {}
    expect(() => new Nieta({ ...base, maxMesasPorLote: 5 })).toThrow(/Intermedia no puede redefinir importar/);
  });

  test('la protección no impide la herencia legítima: una subclase de una clase concreta redefine pasos y llama a super', () => {
    const { bd, s, base } = deps();
    const vistos = [];
    class EstructuraConRegistro extends ImportacionEstructura {
      validarFila(f, i, ctx, o) { vistos.push(i); return super.validarFila(f, i, ctx, o); }
      mensajeAuditoria() { return `${super.mensajeAuditoria()} (con registro)`; }
    }
    const imp = new EstructuraConRegistro({ ...base, maxMesasPorLote: 500 });
    expect(imp).toBeInstanceOf(ImportacionTabular);
    const r = Auditoria.conContexto({ eleccionId: 1 }, () => imp.importar(1, [{ ruta: 'Sede:Norte', mesas: '2' }], { confirmar: true }, admin));
    expect(r).toMatchObject({ validas: 1, mesasCreadas: 2, confirmada: true });
    expect(vistos).toEqual([0]);
    expect(bd.prepare("SELECT evento FROM auditoria WHERE evento LIKE 'Estructura importada%'").get().evento).toBe('Estructura importada (con registro)');
    expect(s.estructura.importacion).toBeInstanceOf(ImportacionEstructura);
    expect(s.votantes.importacion).toBeInstanceOf(ImportacionPadron);
  });

  test('atomicidad: si falla guardar, auditar o notificar, no queda nada guardado', () => {
    const { bd, s, base } = deps();
    const antes = foto(bd);
    // Falla el observador (notificación): se revierten las mesas creadas y la auditoría
    const eventosQueFallan = { notificar: () => { throw new Error('observador caído'); } };
    const imp = new ImportacionEstructura({ ...base, eventos: eventosQueFallan, maxMesasPorLote: 500 });
    expect(() => Auditoria.conContexto({ eleccionId: 1 }, () => imp.importar(1, [{ ruta: 'Sede:Sur', mesas: '3' }], { confirmar: true }, admin))).toThrow('observador caído');
    expect(foto(bd)).toEqual(antes);
    // Falla la auditoría
    const auditoriaQueFalla = { registrar: () => { throw new Error('auditoría caída'); } };
    const imp2 = new ImportacionPadron({ ...base, auditoria: auditoriaQueFalla, validarVotante: (f) => ({ datos: { documento: f.documento, nombre: 'Nombre', telefono: null, mesaId: null }, errores: [] }), indiceMesas: () => ({}) });
    expect(() => imp2.importar(1, [{ documento: '7001' }], { confirmar: true }, admin)).toThrow('auditoría caída');
    expect(foto(bd)).toEqual(antes);
    // Falla dentro de guardar(), después de haber creado las mesas
    class GuardaYFalla extends ImportacionEstructura {
      guardar(e, detalle, o) { const r = super.guardar(e, detalle, o); throw new Error(`falla después de crear ${r.mesasCreadas}`); }
    }
    expect(() => new GuardaYFalla({ ...base, maxMesasPorLote: 500 }).importar(1, [{ ruta: 'Sede:Este', mesas: '2' }], { confirmar: true }, admin)).toThrow('falla después de crear 2');
    expect(foto(bd)).toEqual(antes);
    expect(s.eventos.observadores(EVENTOS.CONFIGURACION_MODIFICADA).length).toBeGreaterThan(0);
  });
});

describe('Equivalencia con la implementación anterior', () => {
  /** Ejecuta la misma secuencia en dos bases idénticas: una con el código anterior y otra con el patrón. */
  function comparar(secuencia) {
    const A = crearEntorno(); const B = crearEntorno();
    const codigos = new Set();
    for (const [i, paso] of secuencia(A).entries()) {
      const pasoB = secuencia(B)[i];
      const antes = resultado(() => Auditoria.conContexto({ eleccionId: paso.eleccion, actor: 'admin' }, paso.antes));
      const ahora = resultado(() => Auditoria.conContexto({ eleccionId: pasoB.eleccion, actor: 'admin' }, pasoB.ahora));
      expect({ paso: paso.nombre, ...ahora }).toEqual({ paso: paso.nombre, ...antes });
      // Las claves del cuerpo de la respuesta llegan en el mismo orden
      if (antes.ok) expect(Object.keys(ahora.ok)).toEqual(Object.keys(antes.ok));
      codigos.add(antes.error?.codigo ?? (antes.ok.confirmada ? 'CONFIRMADA' : 'VISTA_PREVIA'));
    }
    expect(foto(B.bd)).toEqual(foto(A.bd));
    expect(B.notificaciones).toEqual(A.notificaciones);
    return { codigos, A };
  }

  const pasoEstructura = (E, nombre, eleccion, filas, opciones, identidad = admin) => ({
    nombre, eleccion,
    antes: () => importarEstructuraAntes(E.s, E.bd, eleccion, filas, opciones, identidad),
    ahora: () => E.s.estructura.importar(eleccion, filas, opciones, identidad),
  });
  const pasoPadron = (E, nombre, eleccion, filas, opciones, identidad = admin) => ({
    nombre, eleccion,
    antes: () => importarPadronAntes(E.s, E.bd, eleccion, filas, opciones, identidad),
    ahora: () => E.s.votantes.importar(eleccion, filas, opciones, identidad),
  });

  const filasEstructura = [
    { ruta: 'Sede:Norte > Puesto:Colegio A', mesas: '3' },
    { ruta: 'Sede:Norte > Puesto:Colegio B', mesas: 'Mesa 1;Mesa Especial' },
    { ruta: 'Sede:Sur > Colegio C', mesas: 2 },
  ];
  const conErrores = [...filasEstructura, { ruta: '', mesas: '1' }, { ruta: 'Sede:X', mesas: '0' }, { ruta: 'Sede:Y', mesas: '501' }, { ruta: 'Sede: ', mesas: '1' }, null];

  test('estructura: vista previa, errores, confirmación, reimportación, límites, modalidad y permisos', () => {
    const { codigos } = comparar((E) => [
      pasoEstructura(E, 'vista previa válida', E.mixta, filasEstructura, {}),
      pasoEstructura(E, 'vista previa con errores', E.mixta, conErrores, {}),
      pasoEstructura(E, 'confirmar con errores devuelve la vista previa', E.mixta, conErrores, { confirmar: true }),
      pasoEstructura(E, 'confirmar', E.mixta, filasEstructura, { confirmar: true }),
      pasoEstructura(E, 'reimportar: reutiliza unidades e ignora mesas repetidas', E.mixta, [...filasEstructura, { ruta: 'Sede:Norte > Puesto:Colegio A', mesas: '5' }], { confirmar: true }),
      pasoEstructura(E, 'sin filas', E.mixta, [], { confirmar: true }),
      pasoEstructura(E, 'no es una lista', E.mixta, 'texto', {}),
      pasoEstructura(E, 'más de 20000 filas', E.mixta, Array.from({ length: 20001 }, () => ({ ruta: 'A', mesas: '1' })), {}),
      pasoEstructura(E, 'exactamente 20000 filas (vista previa)', E.mixta, Array.from({ length: 20000 }, (_, k) => ({ ruta: `U${k}`, mesas: '1' })), {}),
      pasoEstructura(E, 'elección virtual (antes que el lote vacío)', E.virtual, [], {}),
      pasoEstructura(E, 'elección en curso: el permiso se niega antes que la modalidad y el lote', E.enCurso, [], {}),
      pasoEstructura(E, 'operador sin permiso', E.mixta, filasEstructura, { confirmar: true }, E.sinRol),
      pasoEstructura(E, 'elección inexistente', 99, filasEstructura, {}),
    ]);
    expect([...codigos].sort()).toEqual(['CONFIRMADA', 'DATOS_INVALIDOS', 'ELECCION_INEXISTENTE', 'MODALIDAD_INCOMPATIBLE', 'OPERACION_NO_PERMITIDA', 'VISTA_PREVIA'].sort());
  });

  test('padrón: vista previa, errores por fila, 422, omitir, existentes, actualizar, límites y permisos', () => {
    const filas = [
      { documento: '1001', nombre: 'Ana Pérez', telefono: '+57 300 111 2233', mesa: 'Mesa Especial' },
      { documento: '1002', nombre: 'Luis Gómez', mesa: 'Norte > Colegio A > Mesa 2' },
      { documento: '10 03', nombre: 'Marta Ruiz', mesa: 'mesa 1' }, // ambigua: hay varias «Mesa 1»
      { documento: '1004', nombre: 'Pedro Díaz', mesa: 'Mesa 99' }, // inexistente
      { documento: '12', nombre: 'X', telefono: '123' }, // documento, nombre y teléfono inválidos
      { documento: '1001', nombre: 'Ana Repetida' }, // repetido en el archivo
      { documento: '1005', nombre: 'Sin Mesa' },
      {},
    ];
    const { codigos, A } = comparar((E) => [
      pasoEstructura(E, 'estructura previa', E.mixta, filasEstructura, { confirmar: true }),
      pasoPadron(E, 'vista previa', E.mixta, filas, {}),
      pasoPadron(E, 'confirmar con errores', E.mixta, filas, { confirmar: true }),
      pasoPadron(E, 'confirmar omitiendo errores', E.mixta, filas, { confirmar: true, omitirErrores: true }),
      pasoPadron(E, 'existentes se omiten', E.mixta, [{ documento: '1001', nombre: 'Ana Cambiada' }, { documento: '1006', nombre: 'Nueva Persona' }], { confirmar: true }),
      pasoPadron(E, 'existentes se actualizan', E.mixta, [{ documento: '1002', nombre: 'Luis Actualizado', telefono: '+573009998877' }], { confirmar: true, actualizarExistentes: true }),
      pasoPadron(E, 'actualizar en vista previa', E.mixta, [{ documento: '1005', nombre: 'Otra' }], { actualizarExistentes: true }),
      pasoPadron(E, 'muchas filas (muestra de 20 y 500 errores)', E.mixta, Array.from({ length: 700 }, (_, k) => (k % 2 ? { documento: `D${k}`, nombre: 'Persona Muestra' } : { documento: '1' })), {}),
      pasoPadron(E, 'sin filas', E.mixta, [], { confirmar: true }),
      pasoPadron(E, 'no es una lista', E.mixta, null, {}),
      pasoPadron(E, 'más de 50000 filas', E.mixta, Array.from({ length: 50001 }, () => ({})), {}),
      pasoPadron(E, 'elección virtual: el padrón sí se importa', E.virtual, [{ documento: '2001', nombre: 'Votante Virtual' }], { confirmar: true }),
      pasoPadron(E, 'elección en curso: el permiso se niega antes que el lote', E.enCurso, [], {}),
      pasoPadron(E, 'operador sin permiso', E.mixta, filas, { confirmar: true, omitirErrores: true }, E.sinRol),
    ]);
    expect([...codigos].sort()).toEqual(['CONFIRMADA', 'CUERPO_GRANDE', 'DATOS_INVALIDOS', 'IMPORTACION_CON_ERRORES', 'OPERACION_NO_PERMITIDA', 'VISTA_PREVIA'].sort());
    // La secuencia realmente guardó, auditó y notificó
    expect(A.bd.prepare('SELECT COUNT(*) n FROM votantes WHERE eleccion_id = ?').get(A.mixta).n).toBe(4); // 3 válidas del archivo con errores + 1006
    expect(A.notificaciones.filter((n) => n.datos.origen === 'padron')).toHaveLength(4);
  });
});

describe('Extensibilidad e integración', () => {
  test('una importación nueva reutiliza todo el proceso definiendo solo sus pasos', () => {
    const { bd, s, mixta, enCurso, notificaciones } = crearEntorno();
    class ImportacionCandidatos extends ImportacionTabular {
      permiso() { return { operacion: 'editarCandidatos', descripcion: 'modificar los candidatos' }; }
      validarLote(filas) { if (!Array.isArray(filas) || filas.length === 0) throw new HttpError(400, 'Sin candidatos', 'DATOS_INVALIDOS'); }
      validarFila(f, i) { const nombre = texto(f?.nombre, 80); return nombre.length >= 3 ? { fila: i + 1, nombre } : { fila: i + 1, error: 'Nombre corto' }; }
      armarResumen(detalle) { return { total: detalle.length, errores: detalle.filter((d) => d.error) }; }
      admiteGuardar(r) { return r.errores.length === 0; }
      guardar(e, detalle) {
        const ins = this.bd.prepare('INSERT INTO opciones (eleccion_id, posicion, nombre) VALUES (?, ?, ?)');
        detalle.forEach((d, k) => ins.run(e.id, k + 1, d.nombre));
        return { creados: detalle.length };
      }
      mensajeAuditoria() { return 'Candidatos importados'; }
      datosAuditoria({ guardado }) { return guardado; }
      origen() { return 'candidatos'; }
    }
    const imp = new ImportacionCandidatos({ bd, auditoria: s.auditoria, elecciones: s.elecciones, eventos: s.eventos });
    const ejecutar = (id, filas, o) => Auditoria.conContexto({ eleccionId: id, actor: 'admin' }, () => imp.importar(id, filas, o, admin));
    expect(ejecutar(mixta, [{ nombre: 'Uno' }, { nombre: 'X' }], { confirmar: true })).toEqual({ total: 2, errores: [{ fila: 2, error: 'Nombre corto' }], confirmada: false });
    expect(ejecutar(mixta, [{ nombre: 'Lista Uno' }, { nombre: 'Lista Dos' }], { confirmar: true })).toEqual({ total: 2, errores: [], creados: 2, confirmada: true });
    expect(bd.prepare('SELECT nombre FROM opciones WHERE eleccion_id = ? ORDER BY posicion').all(mixta).map((o) => o.nombre)).toEqual(['Lista Uno', 'Lista Dos']);
    expect(bd.prepare("SELECT contexto FROM auditoria WHERE evento = 'Candidatos importados'").get().contexto).toContain('"creados":2');
    expect(notificaciones.at(-1)).toEqual({ tipo: EVENTOS.CONFIGURACION_MODIFICADA, eleccion: mixta, datos: { origen: 'candidatos' } });
    // Hereda el paso común de autorización: con la elección en curso, el permiso ya no se concede
    expect(resultado(() => ejecutar(enCurso, [{ nombre: 'Tarde' }], { confirmar: true })).error).toMatchObject({ status: 403, codigo: 'OPERACION_NO_PERMITIDA' });
  });

  test('los servicios delegan en su importador conservando la firma', () => {
    const { s, mixta } = crearEntorno();
    const espiaE = jest.spyOn(s.estructura.importacion, 'importar');
    const espiaP = jest.spyOn(s.votantes.importacion, 'importar');
    s.estructura.importar(mixta, [{ ruta: 'A', mesas: '1' }], undefined, admin);
    s.votantes.importar(mixta, [{ documento: '3001', nombre: 'Persona Tres' }], { confirmar: false, ignorado: true }, admin);
    expect(espiaE).toHaveBeenCalledWith(mixta, [{ ruta: 'A', mesas: '1' }], { confirmar: false }, admin);
    expect(espiaP).toHaveBeenCalledWith(mixta, [{ documento: '3001', nombre: 'Persona Tres' }], { confirmar: false, actualizarExistentes: false, omitirErrores: false }, admin);
  });
});
