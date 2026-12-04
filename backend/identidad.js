/**
 * Identidad de quien hace la petición. La decide el SERVIDOR a partir de la
 * sesión de operador; sin sesión, la persona es un votante anónimo. Las
 * antiguas cabeceras x-rol / x-usuario se rechazan.
 */
const { HttpError } = require('./http-utils');

const ANONIMO = Object.freeze({ operadorId: null, usuario: null, adminPlataforma: false, sesion: null });

function leerIdentidad(req, sesiones) {
  if (req.headers['x-rol'] !== undefined || req.headers['x-usuario'] !== undefined) {
    throw new HttpError(400, 'Las cabeceras x-rol y x-usuario no se admiten: inicia sesión como operador', 'CABECERA_NO_ADMITIDA');
  }
  const { sesion, invalida } = sesiones.deLaPeticion(req);
  if (!sesion) return { ...ANONIMO, sesionInvalida: invalida };
  return { operadorId: sesion.operadorId, usuario: sesion.usuario, nombre: sesion.nombre, adminPlataforma: sesion.adminPlataforma, debeCambiarContrasena: sesion.debeCambiarContrasena, sesion };
}

/** Exige sesión de operador (401 si venció, para que la interfaz pida iniciar sesión). */
function exigirOperador(identidad) {
  if (identidad.operadorId) return;
  if (identidad.sesionInvalida) throw new HttpError(401, 'La sesión no es válida o ha expirado', 'SESION_INVALIDA');
  throw new HttpError(401, 'Esta operación requiere iniciar sesión como operador', 'SESION_REQUERIDA');
}

function exigirAdminPlataforma(identidad) {
  exigirOperador(identidad);
  if (!identidad.adminPlataforma) throw new HttpError(403, 'Solo el administrador de la plataforma puede hacer esto', 'OPERACION_NO_PERMITIDA');
}

module.exports = { ANONIMO, leerIdentidad, exigirOperador, exigirAdminPlataforma };
