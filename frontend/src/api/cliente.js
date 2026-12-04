const BASE = import.meta.env.VITE_API_URL || '';

/**
 * Cliente HTTP de la API.
 *
 * - La identidad la da la cookie de sesión (HttpOnly, la gestiona el navegador):
 *   el cliente NUNCA declara su rol ni su usuario.
 * - Con sesión, las peticiones que modifican llevan el token anti-CSRF.
 * - Si el servidor indica que la sesión ya no es válida, se avisa a la app.
 * - Todas las respuestas se NORMALIZAN a { ok, status, codigo, motivo, mensaje, datos }:
 *   el servidor responde unas veces con sobre ({ exito, mensaje, datos }) y otras
 *   con el objeto directamente (/api/estado, /api/jerarquia, /api/tarjeton, GET
 *   /api/sesion). `datos` es siempre el contenido útil.
 */

export const SIN_CONEXION = 'SIN_CONEXION';
const MENSAJE_SIN_CONEXION = 'No se pudo conectar con el servidor. Verifica que la API esté en ejecución.';

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Respuesta normalizada a partir del estado HTTP y del cuerpo JSON (o null si no lo hay). */
export function normalizar(status, cuerpo) {
  const conSobre = esObjeto(cuerpo) && typeof cuerpo.exito === 'boolean';
  return {
    ok: status >= 200 && status < 300,
    status,
    codigo: (esObjeto(cuerpo) && typeof cuerpo.codigo === 'string') ? cuerpo.codigo : null,
    motivo: (esObjeto(cuerpo) && typeof cuerpo.motivo === 'string') ? cuerpo.motivo : null,
    mensaje: (esObjeto(cuerpo) && typeof cuerpo.mensaje === 'string') ? cuerpo.mensaje : null,
    datos: conSobre ? (cuerpo.datos ?? null) : (cuerpo ?? null),
    demo: esObjeto(cuerpo) && cuerpo.demo === true,
  };
}

const sinConexion = () => ({ ok: false, status: 0, codigo: SIN_CONEXION, motivo: null, mensaje: MENSAJE_SIN_CONEXION, datos: null, demo: false });

/**
 * @param {{ csrf?: string }} sesion  solo se usa el token anti-CSRF
 * @param {{ alInvalidarSesion?: () => void }} opciones
 */
export function crearCliente(sesion = {}, { alInvalidarSesion } = {}) {
  async function enviar(metodo, ruta, { cuerpo, cabeceras = {} } = {}) {
    const todas = { ...cabeceras };
    if (sesion.csrf && metodo !== 'GET') todas['X-CSRF-Token'] = sesion.csrf;
    let respuesta;
    try {
      respuesta = await fetch(BASE + ruta, { method: metodo, credentials: 'same-origin', headers: todas, body: cuerpo });
    } catch {
      return sinConexion();
    }
    let json = null;
    try { json = await respuesta.json(); } catch { /* respuesta sin cuerpo JSON */ }
    const r = normalizar(respuesta.status, json);
    if (r.status === 401 && r.codigo === 'SESION_INVALIDA' && alInvalidarSesion) alInvalidarSesion();
    return r;
  }

  return {
    get: (ruta) => enviar('GET', ruta),
    post: (ruta, cuerpo = {}) => enviar('POST', ruta, { cuerpo: JSON.stringify(cuerpo), cabeceras: { 'Content-Type': 'application/json' } }),
    put: (ruta, cuerpo = {}) => enviar('PUT', ruta, { cuerpo: JSON.stringify(cuerpo), cabeceras: { 'Content-Type': 'application/json' } }),
    del: (ruta) => enviar('DELETE', ruta),
  };
}
