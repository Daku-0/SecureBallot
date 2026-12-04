/**
 * Clasificación CONSERVADORA de los rechazos del voto (POST /api/votos, 422).
 *
 * La Facade del backend (Semana09_Facade) rechaza con un texto y SIN código.
 * Estos textos NO son un contrato estable de la API: se reconocen solo si
 * coinciden EXACTAMENTE con los conocidos (la mesa cerrada, con un patrón
 * anclado de principio a fin). Cualquier otro texto se trata como DESCONOCIDO
 * y se muestra un mensaje genérico. Una prueba contra el servidor real
 * (tests/votar-servidor.vtest.js) fija los textos; si cambian, esa prueba falla
 * y la interfaz cae en el mensaje genérico, nunca en uno equivocado.
 *
 * No se inventan códigos: las categorías son internas de la interfaz.
 */
export const RECHAZOS_CONOCIDOS = Object.freeze({
  'El documento no esta habilitado en el padron': 'PADRON',
  'Autenticacion fallida (otp)': 'AUTENTICACION',
  'Autenticacion fallida (verificacion_asistida)': 'AUTENTICACION',
  'El votante ya emitio su voto': 'YA_VOTO',
});
const RE_MESA_CERRADA = /^La mesa "[^"\n]{1,40}" esta cerrada$/;

/** @returns {'PADRON'|'AUTENTICACION'|'YA_VOTO'|'MESA_CERRADA'|'DESCONOCIDO'} */
export function clasificarRechazo(mensaje) {
  if (typeof mensaje !== 'string') return 'DESCONOCIDO';
  if (Object.hasOwn(RECHAZOS_CONOCIDOS, mensaje)) return RECHAZOS_CONOCIDOS[mensaje];
  if (RE_MESA_CERRADA.test(mensaje)) return 'MESA_CERRADA';
  return 'DESCONOCIDO';
}

// Decisión B (fase 6.5): en el canal virtual, padrón y código dan EXACTAMENTE el mismo mensaje
export const MENSAJE_VIRTUAL_NEUTRO = 'El documento o el código no son válidos para votar en este momento';
export const MENSAJE_GENERICO = 'No se pudo registrar el voto. Revisa los datos e inténtalo de nuevo.';

const VIRTUALES = {
  YA_VOTO: 'Ya hay un voto registrado para este documento: no se puede votar dos veces.',
  MESA_CERRADA: 'La urna virtual está cerrada: ya no recibe votos.',
};

/**
 * Mensaje de un rechazo 422 del voto.
 *  - Presencial (lo ve el jurado): el texto del servidor si es un rechazo CONOCIDO
 *    (es el mensaje útil para el jurado); si no, el genérico.
 *  - Virtual (lo ve el votante): padrón y código -> el mismo mensaje neutro; los demás
 *    conocidos, un texto propio; los desconocidos, el genérico.
 */
export function mensajeDeRechazo(mensaje, canal) {
  const tipo = clasificarRechazo(mensaje);
  if (tipo === 'DESCONOCIDO') return MENSAJE_GENERICO;
  if (canal !== 'virtual') return mensaje;
  if (tipo === 'PADRON' || tipo === 'AUTENTICACION') return MENSAJE_VIRTUAL_NEUTRO;
  return VIRTUALES[tipo];
}
