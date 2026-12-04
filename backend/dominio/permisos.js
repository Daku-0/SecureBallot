/**
 * Permisos por ELECCIÓN y ámbito.
 *
 * Los roles no son de la cuenta sino de cada elección (tabla asignaciones):
 *  - ADMIN_ELECTORAL: administra esa elección.
 *  - AUDITOR: consulta auditoría y resultados; puede iniciar el escrutinio.
 *  - JURADO: opera SOLO las mesas que tiene asignadas (vigentes).
 * El administrador de la plataforma crea elecciones y cuentas, y actúa como
 * administrador electoral en todas (regla explícita de la plataforma).
 *
 * accionesPermitidas() es la única tabla de reglas: la usan las rutas para
 * autorizar y la interfaz para decidir qué ofrecer.
 */
const { HttpError } = require('../http-utils');
const { estadoDe } = require('./estados-eleccion');

function rolesEn(bd, identidad, eleccionId) {
  const vacio = { admin: false, adminPlataforma: false, auditor: false, jurado: false, mesas: [], roles: [] };
  if (!identidad?.operadorId) return vacio;
  const filas = bd.prepare('SELECT rol, mesa_id FROM asignaciones WHERE eleccion_id = ? AND operador_id = ? AND hasta IS NULL')
    .all(eleccionId, identidad.operadorId);
  const mesas = filas.filter((f) => f.rol === 'JURADO').map((f) => f.mesa_id);
  const roles = [...new Set(filas.map((f) => f.rol))];
  return {
    adminPlataforma: identidad.adminPlataforma,
    admin: identidad.adminPlataforma || roles.includes('ADMIN_ELECTORAL'),
    auditor: roles.includes('AUDITOR'),
    jurado: mesas.length > 0,
    mesas,
    roles: identidad.adminPlataforma && !roles.includes('ADMIN_ELECTORAL') ? ['ADMIN_ELECTORAL', ...roles] : roles,
  };
}

/** ¿Administra esta elección? (consulta directa, sin calcular todos los roles) */
function esAdminDe(bd, identidad, eleccionId) {
  if (!identidad?.operadorId) return false;
  return identidad.adminPlataforma || Boolean(bd.prepare("SELECT 1 FROM asignaciones WHERE eleccion_id = ? AND operador_id = ? AND rol = 'ADMIN_ELECTORAL' AND hasta IS NULL").get(eleccionId, identidad.operadorId));
}

/** ¿Es jurado vigente de ESTA mesa? */
function esJuradoDe(bd, identidad, eleccionId, mesaId) {
  if (!identidad?.operadorId) return false;
  return Boolean(bd.prepare("SELECT 1 FROM asignaciones WHERE eleccion_id = ? AND operador_id = ? AND rol = 'JURADO' AND mesa_id = ? AND hasta IS NULL").get(eleccionId, identidad.operadorId, mesaId));
}

/** ¿Puede ver la elección? (operadores con algún rol en ella o el administrador de la plataforma) */
const puedeVer = (r) => r.admin || r.auditor || r.jurado;

/**
 * Operaciones que la persona puede hacer ahora en la elección.
 *  - Las que dependen del ESTADO las decide el estado concreto (patrón State).
 *  - Aquí solo quedan las que dependen únicamente del rol.
 */
function accionesPermitidas(eleccion, r) {
  const estado = estadoDe(eleccion.estado);
  const a = [...estado.operaciones(r, eleccion)];
  if (r.admin && estado.admitePersonal()) a.push('gestionarPersonal');
  if (r.admin || r.auditor) a.push('consultarAuditoria', 'consultarParticipacion', 'consultarPadron');
  if (r.adminPlataforma) a.push('duplicar');
  return a;
}

function exigir(acciones, operacion, descripcion = operacion) {
  if (!acciones.includes(operacion)) {
    throw new HttpError(403, `No puedes ${descripcion} con tu rol en esta elección y en su estado actual`, 'OPERACION_NO_PERMITIDA');
  }
}

module.exports = { rolesEn, puedeVer, accionesPermitidas, exigir, esAdminDe, esJuradoDe };
