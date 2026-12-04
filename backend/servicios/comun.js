/** Utilidades compartidas por los servicios. */
const { HttpError } = require('../http-utils');
const { estadoDe } = require('../dominio/estados-eleccion');
const { CicloVidaEleccion } = require('../dominio/ciclo-vida-eleccion');

const texto = (v, max = 200) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
const ahoraISO = () => new Date().toISOString();

function requerido(valor, nombre, { min = 1, max = 200 } = {}) {
  const t = texto(valor, max + 1);
  if (t.length < min || t.length > max) throw new HttpError(400, `${nombre}: entre ${min} y ${max} caracteres`, 'DATOS_INVALIDOS');
  return t;
}

function enteroId(valor, nombre = 'id') {
  const n = Number(valor);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `${nombre} no válido`, 'DATOS_INVALIDOS');
  return n;
}

/** Fecha ISO o null. Acepta cualquier texto que Date entienda; la guarda normalizada en UTC. */
function fecha(valor, nombre) {
  if (valor === null || valor === undefined || valor === '') return null;
  const t = Date.parse(valor);
  if (Number.isNaN(t)) throw new HttpError(400, `${nombre}: fecha no válida`, 'DATOS_INVALIDOS');
  return new Date(t).toISOString();
}

function cargarEleccion(bd, id) {
  const e = bd.prepare('SELECT * FROM elecciones WHERE id = ?').get(enteroId(id, 'Elección'));
  if (!e) throw new HttpError(404, 'La elección no existe', 'ELECCION_INEXISTENTE');
  return e;
}

function exigirEditable(eleccion) {
  if (!estadoDe(eleccion.estado).esEditable()) {
    throw new HttpError(409, 'La elección ya se inició: esta información está protegida contra cambios', 'ELECCION_BLOQUEADA');
  }
}

/**
 * Un cambio de configuración en una elección CONFIGURADA la devuelve a BORRADOR:
 * la revisión que la dejó lista ya no describe lo que hay.
 */
function invalidarRevision(bd, auditoria, eleccion) {
  // Cada estado decide cómo reacciona a la modificación (State): solo CONFIGURADA vuelve a borrador
  const ciclo = new CicloVidaEleccion(eleccion);
  const operacion = ciclo.estado.alModificarConfiguracion();
  if (!operacion) return;
  ciclo.transitar(operacion, {
    bd, auditoria, evento: 'Eleccion vuelve a borrador', nivel: 'WARN', registrarOrigenYDestino: false,
    contexto: { motivo: 'Se modificó la configuración después de marcarla como configurada' },
  });
}

const enMascara = (v) => (v ? `***${String(v).slice(-3)}` : '');

module.exports = { texto, ahoraISO, requerido, enteroId, fecha, cargarEleccion, exigirEditable, invalidarRevision, enMascara };
