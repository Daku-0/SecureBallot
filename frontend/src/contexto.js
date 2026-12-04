// Textos de presentación compartidos (no contienen reglas de autorización)
export const ROLES = [
  { valor: 'ADMIN_ELECTORAL', etiqueta: 'Administrador electoral' },
  { valor: 'AUDITOR', etiqueta: 'Auditor' },
  { valor: 'JURADO', etiqueta: 'Jurado de mesa' },
  { valor: 'ADMIN_PLATAFORMA', etiqueta: 'Administrador de la plataforma' },
  { valor: 'OPERADOR', etiqueta: 'Operador' },
  { valor: 'VOTANTE', etiqueta: 'Votante' },
];
export const etiquetaDeRol = (valor) => ROLES.find((r) => r.valor === valor)?.etiqueta ?? valor;
export const nombreVisible = (clave) => (clave === 'VOTO_BLANCO' ? 'Voto en blanco' : clave);

/** «A», «A o B», «A, B o C» */
export const listaConO = (elementos) => (elementos.length <= 1 ? elementos.join('')
  : `${elementos.slice(0, -1).join(', ')} o ${elementos.at(-1)}`);

// Estados del ciclo de vida (en minúscula: se usan dentro de frases)
export const ESTADOS_ELECCION = {
  BORRADOR: 'en borrador',
  CONFIGURADA: 'configurada',
  EN_CURSO: 'en curso',
  CERRADA: 'cerrada',
  EN_ESCRUTINIO: 'en escrutinio',
  PUBLICADA: 'publicada',
  ARCHIVADA: 'archivada',
  CANCELADA: 'cancelada',
};
export const TONO_ESTADO = {
  BORRADOR: 'neutro', CONFIGURADA: 'info', EN_CURSO: 'activo', CERRADA: 'atencion',
  EN_ESCRUTINIO: 'info', PUBLICADA: 'definitivo', ARCHIVADA: 'neutro', CANCELADA: 'peligro',
};
export const mayuscula = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);
export const estadoLegible = (e) => mayuscula(ESTADOS_ELECCION[e] ?? e);

export const TIPOS_ELECCION = [
  { valor: 'ESTUDIANTIL', etiqueta: 'Estudiantil' }, { valor: 'INSTITUCIONAL', etiqueta: 'Institucional' },
  { valor: 'MUNICIPAL', etiqueta: 'Municipal' }, { valor: 'DEPARTAMENTAL', etiqueta: 'Departamental' },
  { valor: 'NACIONAL', etiqueta: 'Nacional' }, { valor: 'OTRA', etiqueta: 'Otra' },
];
export const MODALIDADES = [
  { valor: 'PRESENCIAL', etiqueta: 'Presencial' }, { valor: 'VIRTUAL', etiqueta: 'Virtual' }, { valor: 'MIXTA', etiqueta: 'Mixta (presencial y virtual)' },
];
export const etiquetaDe = (lista, valor) => lista.find((x) => x.valor === valor)?.etiqueta ?? valor;

export const fechaHora = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' });
};
/** ISO (UTC) → valor de <input type="datetime-local"> en hora local, y al revés. */
export const aLocal = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const deLocal = (v) => (v ? new Date(v).toISOString() : null);
