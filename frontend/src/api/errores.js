import { SIN_CONEXION } from './cliente.js';

/**
 * Catálogo centralizado de los códigos de error que emite el backend.
 *
 * - `mensaje`: texto por defecto si el servidor no envía uno (el del servidor,
 *   más concreto, tiene prioridad).
 * - `orientacion`: qué puede hacer la persona. No decide permisos: solo explica
 *   la respuesta que ya dio el servidor.
 *
 */
export const CATALOGO_ERRORES = Object.freeze({
  // Conexión y protocolo
  [SIN_CONEXION]: { mensaje: 'No se pudo conectar con el servidor. Verifica que la API esté en ejecución.', orientacion: 'Vuelve a intentarlo en unos segundos.' },
  ERROR_INTERNO: { mensaje: 'Ocurrió un error interno en el servidor.', orientacion: 'Vuelve a intentarlo; si persiste, avisa al administrador.' },
  NO_ENCONTRADA: { mensaje: 'La ruta solicitada no existe.' },
  METODO_NO_PERMITIDO: { mensaje: 'Método no permitido para esta ruta.' },
  RUTA_INVALIDA: { mensaje: 'Ruta mal formada.' },
  JSON_INVALIDO: { mensaje: 'La solicitud no es un objeto JSON válido.' },
  CUERPO_GRANDE: { mensaje: 'El contenido enviado es demasiado grande.' },
  CABECERA_NO_ADMITIDA: { mensaje: 'La solicitud incluye cabeceras de identidad que ya no se admiten.' },
  CSRF_INVALIDO: { mensaje: 'Falta o no es válido el token anti-CSRF de la sesión.', orientacion: 'Recarga la página o vuelve a iniciar sesión.' },
  ERROR: { mensaje: 'No se pudo completar la operación.' },

  // Sesión
  SESION_INVALIDA: { mensaje: 'La sesión no es válida o ha expirado.', orientacion: 'Inicia sesión de nuevo con «Acceso de operadores».' },
  CREDENCIALES_INVALIDAS: { mensaje: 'Usuario o contraseña incorrectos.' },
  SESION_LIMITE: { mensaje: 'Demasiados intentos fallidos.', orientacion: 'Espera unos minutos antes de volver a intentarlo.' },
  DATOS_INCOMPLETOS: { mensaje: 'Indica el usuario y la contraseña.' },

  // Autorización
  ROL_NO_AUTORIZADO: { mensaje: 'Tu credencial no permite esta operación.', orientacion: 'Inicia sesión con una cuenta que tenga permiso para hacerla.' },
  JUSTIFICACION_INVALIDA: { mensaje: 'La justificación no es válida.' },

  // Resultados (Proxy de protección)
  ELECCION_ABIERTA: { mensaje: 'Los resultados no están disponibles mientras la elección siga abierta.', orientacion: 'Vuelve cuando todas las mesas estén cerradas. Puedes seguir el avance en el Panel electoral.' },

  // Voto y mesas
  DOCUMENTO_INVALIDO: { mensaje: 'El documento debe tener entre 6 y 12 dígitos.' },
  CANAL_INVALIDO: { mensaje: 'El canal debe ser presencial o virtual.' },
  CANDIDATO_INVALIDO: { mensaje: 'La opción marcada no está en el tarjetón.' },
  DISPOSITIVO_INVALIDO: { mensaje: 'Falta el identificador del dispositivo.', orientacion: 'Recarga la página e inténtalo de nuevo.' },
  MESA_INEXISTENTE: { mensaje: 'La mesa no existe.' },
  MESA_INVALIDA: { mensaje: 'La urna virtual no recibe votos presenciales.' },
  MESA_NO_ASIGNADA: { mensaje: 'Esta mesa no es la asignada a tu cuenta de jurado.' },
  JURADO_SIN_MESA: { mensaje: 'Tu cuenta de jurado no tiene una mesa asignada.' },

  // Plataforma y elecciones
  SESION_REQUERIDA: { mensaje: 'Esta operación requiere iniciar sesión como operador.' },
  CAMBIO_CONTRASENA_REQUERIDO: { mensaje: 'Debes cambiar tu contraseña temporal antes de continuar.' },
  CONTRASENA_DEBIL: { mensaje: 'La contraseña debe tener entre 10 y 128 caracteres, con letras y números.' },
  USUARIO_DUPLICADO: { mensaje: 'Ya existe un operador con ese usuario.' },
  OPERADOR_INEXISTENTE: { mensaje: 'El operador no existe o está inactivo.' },
  OPERACION_NO_PERMITIDA: { mensaje: 'Tu rol en esta elección no permite esta operación en su estado actual.' },
  DATOS_INVALIDOS: { mensaje: 'Revisa los datos enviados.' },
  REGLAS_INVALIDAS: { mensaje: 'Alguna regla tiene un valor no válido.' },
  ELECCION_INEXISTENTE: { mensaje: 'La elección no existe.' },
  ELECCION_BLOQUEADA: { mensaje: 'La elección ya se inició: esta información está protegida contra cambios.' },
  TRANSICION_NO_PERMITIDA: { mensaje: 'Ese cambio de estado no está permitido.' },
  CONFIGURACION_INCOMPLETA: { mensaje: 'La configuración tiene problemas: revisa la lista en el resumen.' },
  FUERA_DE_HORARIO: { mensaje: 'La operación está fuera del horario de la elección.' },
  MESAS_ABIERTAS: { mensaje: 'Aún hay mesas abiertas y no ha llegado la hora de cierre.' },
  MODALIDAD_INCOMPATIBLE: { mensaje: 'La modalidad de la elección no admite esta operación.' },
  NOMBRE_DUPLICADO: { mensaje: 'Ya existe un elemento con ese nombre.' },
  NODO_INEXISTENTE: { mensaje: 'La unidad no existe.' },
  NODO_NO_VACIO: { mensaje: 'La unidad tiene subdivisiones o mesas.' },
  ESTRUCTURA_INVALIDA: { mensaje: 'Una unidad no puede quedar dentro de sí misma.' },
  CANDIDATO_INEXISTENTE: { mensaje: 'El candidato no existe.' },
  VOTANTE_INEXISTENTE: { mensaje: 'El votante no existe.' },
  VOTANTE_DUPLICADO: { mensaje: 'Ese documento ya está en el padrón.' },
  IMPORTACION_CON_ERRORES: { mensaje: 'La importación tiene filas con errores.' },
  YA_VOTO: { mensaje: 'Esta persona ya votó.' },
  ASIGNACION_INVALIDA: { mensaje: 'Los jurados se asignan a mesas presenciales abiertas.' },
  ASIGNACION_DUPLICADA: { mensaje: 'Esa asignación ya existe.' },
  ASIGNACION_INEXISTENTE: { mensaje: 'La asignación no existe o ya fue retirada.' },
  CONFLICTO_DE_ROLES: { mensaje: 'Un auditor no puede ser jurado ni administrador en la misma elección.' },
  VOTACION_NO_DISPONIBLE: { mensaje: 'La elección o la mesa no están recibiendo votos.' },
  CANAL_NO_DISPONIBLE: { mensaje: 'Esta elección no tiene ese canal de votación.' },
  MESA_INCORRECTA: { mensaje: 'Este votante no está asignado a esta mesa.' },
  MESA_CERRADA: { mensaje: 'La mesa ya está cerrada.' },
  OTP_LIMITE: { mensaje: 'Se alcanzó el límite de códigos.', orientacion: 'Intenta de nuevo en unos minutos.' },
  CONTACTO_INVALIDO: { mensaje: 'Indica el teléfono en formato internacional (+57...).' },
  RESULTADOS_NO_DISPONIBLES: { mensaje: 'Los resultados están disponibles después del escrutinio.' },
  SIN_ESCRUTINIO: { mensaje: 'Esta elección no tiene escrutinio.' },
  ESCRUTINIO_INCONSISTENTE: { mensaje: 'El escrutinio tiene actas con diferencias: no se puede publicar.' },
});

const POR_ESTADO = { 401: 'SESION_INVALIDA', 403: 'OPERACION_NO_PERMITIDA', 404: 'NO_ENCONTRADA', 413: 'CUERPO_GRANDE', 429: 'SESION_LIMITE', 500: 'ERROR_INTERNO' };

/**
 * Texto que se muestra para una respuesta fallida.
 * @param {{ codigo?: string|null, mensaje?: string|null, motivo?: string|null, status?: number }} r respuesta normalizada
 * @param {string} [porDefecto] mensaje si no hay ninguno mejor
 * @returns {{ mensaje: string, orientacion: string, codigo: string|null, motivo: string|null }}
 */
export function describirError(r, porDefecto = 'No se pudo completar la operación') {
  const entrada = CATALOGO_ERRORES[r?.codigo] || CATALOGO_ERRORES[POR_ESTADO[r?.status]] || null;
  return {
    mensaje: r?.mensaje || entrada?.mensaje || porDefecto,
    orientacion: entrada?.orientacion || '',
    codigo: r?.codigo ?? null,
    motivo: r?.motivo ?? null,
  };
}
