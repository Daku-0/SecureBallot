/**
 * Rutas de la API. Cada ruta: [MÉTODO, '/api/ruta/:param', manejador, opciones].
 * Los manejadores solo traducen HTTP ↔ servicios; las reglas viven en los servicios y el dominio.
 */
const { HttpError } = require('../http-utils');
const { exigirOperador, exigirAdminPlataforma } = require('../identidad');
const { cookieSesion, cookieBorrada, vistaSesion, DURACION_MS } = require('../sesiones');
const { texto } = require('../servicios/comun');
const { exigir } = require('../dominio/permisos');

const ok = (datos, mensaje, status = 200) => ({ status, cuerpo: { exito: true, mensaje, datos } });
const operador = (fn) => (c) => { exigirOperador(c.identidad); return fn(c); };
const adminPlataforma = (fn) => (c) => { exigirAdminPlataforma(c.identidad); return fn(c); };
const IMPORTACION = { limiteBytes: 12 * 1024 * 1024 };

const RUTAS = [
  // --- Sesión ----------------------------------------------------------------------
  ['GET', '/api/sesion', ({ ctx, identidad }) => ({
    status: 200, cuerpo: vistaSesion(identidad.sesion, ctx.modo),
    cabeceras: identidad.sesionInvalida ? { 'Set-Cookie': cookieBorrada() } : undefined,
  }), { sinCambioContrasena: true }],

  ['POST', '/api/sesion', ({ ctx, s, cuerpo }) => {
    const usuario = texto(cuerpo.usuario, 40);
    const contrasena = typeof cuerpo.contrasena === 'string' ? cuerpo.contrasena.slice(0, 128) : '';
    if (!usuario || !contrasena) throw new HttpError(400, 'Indica el usuario y la contraseña', 'DATOS_INCOMPLETOS');
    const r = ctx.sesiones.iniciar(usuario, contrasena);
    if (!r.ok) {
      s.auditoria.registrar('WARN', 'Inicio de sesion fallido', { usuario, motivo: r.codigo }, { eleccionId: null });
      if (r.codigo === 'SESION_LIMITE') throw new HttpError(429, 'Demasiados intentos fallidos. Espera unos minutos', 'SESION_LIMITE');
      throw new HttpError(401, 'Usuario o contraseña incorrectos', 'CREDENCIALES_INVALIDAS');
    }
    s.auditoria.registrar('INFO', 'Inicio de sesion', { usuario: r.sesion.usuario }, { eleccionId: null });
    return { ...ok(vistaSesion(r.sesion, ctx.modo), 'Sesión iniciada'), cabeceras: { 'Set-Cookie': cookieSesion(r.token, Math.floor(DURACION_MS / 1000)) } };
  }, { sinCsrf: true, sinCambioContrasena: true }],

  ['POST', '/api/sesion/cerrar', ({ ctx, s, identidad }) => {
    if (identidad.sesion) {
      ctx.sesiones.cerrar(identidad.sesion.idHash);
      s.auditoria.registrar('INFO', 'Cierre de sesion', { usuario: identidad.usuario }, { eleccionId: null });
    }
    return { ...ok(null, 'Sesión cerrada'), cabeceras: { 'Set-Cookie': cookieBorrada() } };
  }, { sinCambioContrasena: true }],

  ['POST', '/api/sesion/contrasena', operador(({ s, identidad, cuerpo }) => {
    s.operadores.cambiarPropia(identidad.operadorId, cuerpo.actual, cuerpo.nueva);
    return ok(null, 'Contraseña actualizada');
  }), { sinCambioContrasena: true }],

  // --- Operadores (administrador de la plataforma) ----------------------------------
  ['GET', '/api/operadores', adminPlataforma(({ s, query }) => ok({ operadores: s.operadores.listar({ q: query.get('q') || '' }) }))],
  ['POST', '/api/operadores', adminPlataforma(({ s, cuerpo }) => ok(s.operadores.crear(cuerpo), 'Operador creado', 201))],
  ['PUT', '/api/operadores/:op', adminPlataforma(({ s, params, cuerpo, identidad }) => ok(s.operadores.actualizar(params.op, cuerpo, identidad.operadorId), 'Operador actualizado'))],
  ['POST', '/api/operadores/:op/contrasena', adminPlataforma(({ s, params, cuerpo }) => {
    s.operadores.restablecerContrasena(params.op, cuerpo.contrasena);
    return ok(null, 'Contraseña temporal asignada: deberá cambiarla al iniciar sesión');
  })],
  ['GET', '/api/auditoria/plataforma', adminPlataforma(({ s, query }) => ok({
    ...s.auditoria.verificar(null), entradas: s.auditoria.listar(null, { limite: Math.min(Number(query.get('limite')) || 100, 500) }),
  }))],

  // --- Elecciones -------------------------------------------------------------------
  ['GET', '/api/elecciones', operador(({ s, identidad }) => ok({ elecciones: s.elecciones.listar(identidad) }))],
  ['POST', '/api/elecciones', operador(({ s, identidad, cuerpo }) => ok({ id: s.elecciones.crear(cuerpo, identidad) }, 'Elección creada en borrador', 201))],
  ['GET', '/api/elecciones/:id', operador(({ s, identidad, params }) => ok(s.elecciones.detalle(params.id, identidad)))],
  ['PUT', '/api/elecciones/:id', operador(({ s, identidad, params, cuerpo }) => { s.elecciones.actualizar(params.id, cuerpo, identidad); return ok(null, 'Configuración guardada'); })],
  ['POST', '/api/elecciones/:id/configurar', operador(({ s, identidad, params }) => { s.elecciones.marcarConfigurada(params.id, identidad); return ok(null, 'Elección marcada como configurada'); })],
  ['POST', '/api/elecciones/:id/borrador', operador(({ s, identidad, params }) => { s.elecciones.volverABorrador(params.id, identidad); return ok(null, 'Elección devuelta a borrador'); })],
  ['POST', '/api/elecciones/:id/iniciar', operador(({ s, identidad, params }) => { s.elecciones.iniciar(params.id, identidad); return ok(null, 'Elección iniciada: la configuración quedó bloqueada'); })],
  ['POST', '/api/elecciones/:id/cerrar', operador(({ s, identidad, params }) => { s.elecciones.cerrar(params.id, identidad); return ok(null, 'Elección cerrada'); })],
  ['POST', '/api/elecciones/:id/escrutinio', operador(({ s, identidad, params }) => {
    const r = s.escrutinio.iniciar(params.id, identidad);
    return ok(r, r.consistente ? 'Escrutinio realizado: todas las actas cuadran' : 'Escrutinio realizado con diferencias en algunas actas');
  })],
  ['POST', '/api/elecciones/:id/publicar', operador(({ s, identidad, params, cuerpo }) => ok(s.escrutinio.publicar(params.id, cuerpo, identidad), 'Resultados publicados'))],
  ['POST', '/api/elecciones/:id/notificar', operador(({ s, identidad, params, cuerpo }) => ok(s.escrutinio.notificar(params.id, cuerpo, identidad), 'Aviso enviado'))],
  ['POST', '/api/elecciones/:id/cancelar', operador(({ s, identidad, params, cuerpo }) => { s.elecciones.cancelar(params.id, cuerpo.justificacion, identidad); return ok(null, 'Elección cancelada'); })],
  ['POST', '/api/elecciones/:id/archivar', operador(({ s, identidad, params, cuerpo }) => { s.elecciones.archivar(params.id, cuerpo.justificacion, identidad); return ok(null, 'Elección archivada'); })],
  ['POST', '/api/elecciones/:id/duplicar', operador(({ s, identidad, params }) => ok({ id: s.elecciones.duplicar(params.id, identidad) }, 'Elección duplicada como borrador', 201))],

  // --- Estructura -------------------------------------------------------------------
  ['GET', '/api/elecciones/:id/estructura', operador(({ s, identidad, params }) => {
    const { eleccion } = s.elecciones.contextoOperador(params.id, identidad);
    return ok(s.estructura.arbol(eleccion.id));
  })],
  ['GET', '/api/elecciones/:id/mesas', operador(({ s, identidad, params }) => {
    const { eleccion } = s.elecciones.contextoOperador(params.id, identidad);
    return ok({ mesas: s.estructura.mesas(eleccion.id) });
  })],
  ['POST', '/api/elecciones/:id/nodos', operador(({ s, identidad, params, cuerpo }) => ok({ id: s.estructura.crearNodo(params.id, cuerpo, identidad) }, 'Unidad creada', 201))],
  ['PUT', '/api/elecciones/:id/nodos/:nodo', operador(({ s, identidad, params, cuerpo }) => { s.estructura.editarNodo(params.id, params.nodo, cuerpo, identidad); return ok(null, 'Unidad actualizada'); })],
  ['DELETE', '/api/elecciones/:id/nodos/:nodo', operador(({ s, identidad, params }) => { s.estructura.eliminarNodo(params.id, params.nodo, identidad); return ok(null, 'Unidad eliminada'); })],
  ['POST', '/api/elecciones/:id/mesas', operador(({ s, identidad, params, cuerpo }) => {
    const ids = s.estructura.crearMesas(params.id, cuerpo, identidad);
    return ok({ ids }, `${ids.length} mesa(s) creada(s)`, 201);
  })],
  ['PUT', '/api/elecciones/:id/mesas/:mesa', operador(({ s, identidad, params, cuerpo }) => { s.estructura.editarMesa(params.id, params.mesa, cuerpo, identidad); return ok(null, 'Mesa actualizada'); })],
  ['DELETE', '/api/elecciones/:id/mesas/:mesa', operador(({ s, identidad, params }) => { s.estructura.eliminarMesa(params.id, params.mesa, identidad); return ok(null, 'Mesa eliminada'); })],
  ['POST', '/api/elecciones/:id/mesas/:mesa/cerrar', operador(({ s, identidad, params }) => ok(null, s.votacion.cerrarMesa(params.id, params.mesa, identidad).mensaje))],
  ['POST', '/api/elecciones/:id/estructura/importar', operador(({ s, identidad, params, cuerpo }) => {
    const r = s.estructura.importar(params.id, cuerpo.filas, { confirmar: cuerpo.confirmar === true }, identidad);
    return ok(r, r.confirmada ? `Estructura importada: ${r.mesasCreadas} mesa(s) nueva(s)` : 'Vista previa de la importación');
  }), IMPORTACION],

  // --- Candidatos -------------------------------------------------------------------
  ['GET', '/api/elecciones/:id/candidatos', operador(({ s, identidad, params }) => {
    const { eleccion } = s.elecciones.contextoOperador(params.id, identidad);
    return ok({ candidatos: s.candidatos.listar(eleccion.id) });
  })],
  ['POST', '/api/elecciones/:id/candidatos', operador(({ s, identidad, params, cuerpo }) => ok({ id: s.candidatos.crear(params.id, cuerpo, identidad) }, 'Candidato registrado', 201))],
  ['PUT', '/api/elecciones/:id/candidatos/:c', operador(({ s, identidad, params, cuerpo }) => { s.candidatos.editar(params.id, params.c, cuerpo, identidad); return ok(null, 'Candidato actualizado'); })],
  ['POST', '/api/elecciones/:id/candidatos/:c/estado', operador(({ s, identidad, params, cuerpo }) => {
    s.candidatos.cambiarEstado(params.id, params.c, cuerpo.estado, identidad);
    return ok(null, cuerpo.estado === 'RETIRADA' ? 'Candidato retirado del tarjetón' : 'Candidato reactivado');
  })],
  ['POST', '/api/elecciones/:id/candidatos-orden', operador(({ s, identidad, params, cuerpo }) => { s.candidatos.reordenar(params.id, cuerpo.ids, identidad); return ok(null, 'Orden actualizado'); })],

  // --- Padrón -----------------------------------------------------------------------
  ['GET', '/api/elecciones/:id/votantes', operador(({ s, identidad, params, query }) => ok(s.votantes.listar(params.id, {
    q: query.get('q') || '', mesaId: query.get('mesa') || undefined, participacion: query.get('participacion') || undefined,
    pagina: query.get('pagina'), tamano: query.get('tamano'),
  }, identidad)))],
  ['POST', '/api/elecciones/:id/votantes', operador(({ s, identidad, params, cuerpo }) => ok({ id: s.votantes.crear(params.id, cuerpo, identidad) }, 'Votante registrado', 201))],
  ['PUT', '/api/elecciones/:id/votantes/:v', operador(({ s, identidad, params, cuerpo }) => { s.votantes.editar(params.id, params.v, cuerpo, identidad); return ok(null, 'Votante actualizado'); })],
  ['DELETE', '/api/elecciones/:id/votantes/:v', operador(({ s, identidad, params }) => { s.votantes.eliminar(params.id, params.v, identidad); return ok(null, 'Votante retirado del padrón'); })],
  ['POST', '/api/elecciones/:id/votantes/:v/inhabilitar', operador(({ s, identidad, params, cuerpo }) => {
    s.votantes.inhabilitarEnCurso(params.id, params.v, cuerpo.justificacion, identidad);
    return ok(null, 'Votante inhabilitado (excepción registrada en la auditoría)');
  })],
  ['POST', '/api/elecciones/:id/votantes-importar', operador(({ s, identidad, params, cuerpo }) => {
    const r = s.votantes.importar(params.id, cuerpo.filas, {
      confirmar: cuerpo.confirmar === true, actualizarExistentes: cuerpo.actualizarExistentes === true, omitirErrores: cuerpo.omitirErrores === true,
    }, identidad);
    return ok(r, r.confirmada ? 'Padrón importado' : 'Vista previa de la importación');
  }), IMPORTACION],
  ['GET', '/api/elecciones/:id/participacion', operador(({ s, identidad, params }) => ok(s.votantes.resumenParticipacion(params.id, identidad)))],

  // --- Personal ---------------------------------------------------------------------
  ['GET', '/api/elecciones/:id/personal', operador(({ s, identidad, params, query }) => {
    const { eleccion } = s.elecciones.contextoOperador(params.id, identidad);
    return ok({ asignaciones: s.personal.listar(eleccion.id, { historial: query.get('historial') === '1' }) });
  })],
  ['GET', '/api/elecciones/:id/operadores-disponibles', operador(({ s, identidad, params, query }) => {
    const { acciones } = s.elecciones.contextoOperador(params.id, identidad);
    exigir(acciones, 'gestionarPersonal', 'asignar personal');
    return ok({ operadores: s.operadores.listar({ q: query.get('q') || '', soloActivos: true }).map(({ id, usuario, nombre, adminPlataforma }) => ({ id, usuario, nombre, adminPlataforma })) });
  })],
  ['POST', '/api/elecciones/:id/personal', operador(({ s, identidad, params, cuerpo }) => { s.personal.asignar(params.id, cuerpo, identidad); return ok(null, 'Asignación registrada', 201); })],
  ['POST', '/api/elecciones/:id/personal/:a/retirar', operador(({ s, identidad, params, cuerpo }) => { s.personal.retirar(params.id, params.a, cuerpo, identidad); return ok(null, 'Asignación retirada'); })],

  // --- Votación (pública: el votante no inicia sesión) --------------------------------
  ['GET', '/api/elecciones/:id/tarjeton', ({ s, identidad, params, query }) => ok(s.votacion.tarjeton(params.id, query.get('mesa'), identidad))],
  ['POST', '/api/elecciones/:id/otp', ({ s, params, cuerpo }) => {
    const r = s.votacion.pedirCodigo(params.id, cuerpo.documento);
    return ok({ venceEnMinutos: r.venceEnMinutos }, r.mensaje);
  }],
  ['POST', '/api/elecciones/:id/votos', ({ s, identidad, params, cuerpo }) => {
    const r = s.votacion.votar(params.id, { ...cuerpo }, identidad);
    if (!r.exito) return { status: 422, cuerpo: { exito: false, mensaje: r.mensaje } };
    return ok({ comprobante: r.comprobante, canal: r.canal, mesa: r.mesa }, r.mensaje, 201);
  }],

  // --- Resultados y auditoría -----------------------------------------------------------
  ['GET', '/api/elecciones/:id/resultados', operador(({ s, identidad, params }) => ok(s.escrutinio.resultados(params.id, identidad)))],
  ['POST', '/api/elecciones/:id/reporte', operador(({ s, identidad, params, cuerpo }) => ok(s.escrutinio.reporte(params.id, cuerpo, identidad)))],
  ['GET', '/api/elecciones/:id/auditoria', operador(({ s, identidad, params, query }) => {
    const { eleccion, acciones } = s.elecciones.contextoOperador(params.id, identidad);
    exigir(acciones, 'consultarAuditoria', 'consultar la auditoría');
    const limite = Math.min(Math.max(Number(query.get('limite')) || 100, 1), 500);
    const verificacion = s.auditoria.verificar(eleccion.id);
    const entradas = s.auditoria.listar(eleccion.id, { limite });
    s.auditoria.registrar('INFO', 'Consulta de auditoria', { usuario: identidad.usuario });
    return ok({ ...verificacion, entradas });
  })],

  // --- Público ----------------------------------------------------------------------------
  ['GET', '/api/publico/elecciones', ({ s }) => ok({ elecciones: s.elecciones.listarPublicas() })],
  ['GET', '/api/publico/elecciones/:id', ({ s, params }) => ok(s.elecciones.detallePublico(params.id))],
  ['GET', '/api/publico/elecciones/:id/resultados', ({ s, params }) => ok(s.escrutinio.resultados(params.id, null, { publico: true }))],
  ['GET', '/api/comprobantes/:codigo', ({ s, params }) => ok(s.votacion.verificarComprobante(params.codigo))],
  ['GET', '/api/sms-simulado', ({ s, ctx, query }) => {
    if (!ctx.smsSimulado) throw new HttpError(404, 'Ruta no encontrada', 'NO_ENCONTRADA');
    return ok({ mensajes: s.votacion.buzonSimulado(query.get('telefono')) });
  }],
];

/** Compila '/api/x/:id' a una expresión regular con grupos nombrados. */
function compilar([metodo, ruta, manejador, opciones = {}]) {
  const nombres = [];
  const patron = new RegExp(`^${ruta.replace(/:([a-z]+)/g, (_, n) => { nombres.push(n); return '([^/]+)'; })}$`);
  return { metodo, ruta, patron, nombres, manejador, ...opciones };
}

module.exports = { rutas: RUTAS.map(compilar) };
