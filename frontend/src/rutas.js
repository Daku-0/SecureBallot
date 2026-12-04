/**
 * Mapa de NAVEGACIÓN. No es una regla de autorización: cada operación la vuelve
 * a autorizar el servidor. Las secciones de una elección se ofrecen según los
 * roles de la persona EN ESA elección (misRoles) y las acciones que el servidor
 * declara (accionesPermitidas).
 */
export const RUTAS_PUBLICAS = Object.freeze([
  { ruta: '/votar', etiqueta: 'Votar', icono: 'votar' },
  { ruta: '/consultar', etiqueta: 'Resultados', icono: 'resultados' },
  { ruta: '/comprobante', etiqueta: 'Verificar comprobante', icono: 'check' },
  { ruta: '/telefono', etiqueta: 'Teléfono simulado', icono: 'movil' },
]);

export const RUTAS_OPERADOR = Object.freeze([
  { ruta: '/elecciones', etiqueta: 'Elecciones', icono: 'eleccion' },
  { ruta: '/operadores', etiqueta: 'Operadores', icono: 'jurados', soloAdminPlataforma: true },
  { ruta: '/cuenta', etiqueta: 'Mi cuenta', icono: 'sesion' },
]);

const admin = (e) => e.misRoles.includes('ADMIN_ELECTORAL');
const auditor = (e) => e.misRoles.includes('AUDITOR');
const jurado = (e) => e.misRoles.includes('JURADO');
const operaJornada = (e) => ['EN_CURSO', 'CERRADA', 'EN_ESCRUTINIO', 'PUBLICADA', 'ARCHIVADA', 'CANCELADA'].includes(e.estado);

export const SECCIONES_ELECCION = Object.freeze([
  { sub: '', etiqueta: 'Resumen', visible: () => true },
  { sub: 'configuracion', etiqueta: 'Configuración', visible: (e) => admin(e) || auditor(e) },
  { sub: 'estructura', etiqueta: 'Estructura', visible: (e) => admin(e) || auditor(e) },
  { sub: 'candidatos', etiqueta: 'Candidatos', visible: (e) => admin(e) || auditor(e) },
  { sub: 'padron', etiqueta: 'Padrón', visible: (e) => e.puede('consultarPadron') },
  { sub: 'personal', etiqueta: 'Personal', visible: (e) => admin(e) || auditor(e) },
  { sub: 'jornada', etiqueta: 'Jornada', visible: (e) => (admin(e) || auditor(e)) && operaJornada(e) },
  { sub: 'mi-mesa', etiqueta: 'Mi mesa', visible: (e) => jurado(e) },
  { sub: 'resultados', etiqueta: 'Resultados', visible: (e) => (admin(e) || auditor(e)) && ['EN_ESCRUTINIO', 'PUBLICADA', 'ARCHIVADA', 'CERRADA'].includes(e.estado) },
  { sub: 'auditoria', etiqueta: 'Auditoría', visible: (e) => e.puede('consultarAuditoria') },
]);

/** Vista de inicio ('/' redirige aquí). */
export const inicioDe = (sesion) => (sesion.autenticado ? '/elecciones' : '/votar');
