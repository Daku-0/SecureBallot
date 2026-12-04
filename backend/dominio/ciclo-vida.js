/**
 * Ciclo de vida de una elección:
 *   BORRADOR → CONFIGURADA → EN_CURSO → CERRADA → EN_ESCRUTINIO → PUBLICADA → ARCHIVADA
 *   (CANCELADA desde BORRADOR, CONFIGURADA, EN_CURSO o CERRADA; luego solo ARCHIVADA)
 *
 * Las transiciones y lo que admite cada estado están en los estados concretos
 * (patrón State: estados-eleccion.js y ciclo-vida-eleccion.js); el grafo también
 * está en la base (tabla transiciones + trigger). Aquí están las CONDICIONES que
 * dependen de los datos: qué debe cumplir la configuración para poder marcarse
 * como configurada o iniciarse.
 */
const { ESTADOS, estadoDe } = require('./estados-eleccion');

// El comportamiento por estado vive en los estados concretos (patrón State, estados-eleccion.js)
const esEditable = (estado) => estadoDe(estado).esEditable();
const EDITABLES = Object.freeze(ESTADOS.filter(esEditable));
const MODALIDADES = Object.freeze(['PRESENCIAL', 'VIRTUAL', 'MIXTA']);
const usaPresencial = (m) => m === 'PRESENCIAL' || m === 'MIXTA';
const usaVirtual = (m) => m === 'VIRTUAL' || m === 'MIXTA';

/**
 * Revisión de la configuración. `errores` impiden configurar/iniciar;
 * `advertencias` se muestran pero no bloquean.
 */
function revisarConfiguracion(bd, eleccion, reglas) {
  const errores = [];
  const advertencias = [];
  const id = eleccion.id;
  const uno = (sql, ...p) => bd.prepare(sql).get(...p);

  if (!eleccion.nombre?.trim()) errores.push('La elección no tiene nombre.');
  const f = ['fecha_inscripcion', 'fecha_preparacion', 'fecha_apertura', 'fecha_cierre'].map((c) => eleccion[c]);
  if (!eleccion.fecha_apertura || !eleccion.fecha_cierre) errores.push('Faltan las fechas de apertura y cierre.');
  else {
    const definidas = f.filter(Boolean).map((x) => Date.parse(x));
    for (let i = 1; i < definidas.length; i++) {
      if (definidas[i] < definidas[i - 1]) { errores.push('Las fechas deben ir en orden: inscripción, preparación, apertura y cierre.'); break; }
    }
    if (Date.parse(eleccion.fecha_cierre) <= Date.parse(eleccion.fecha_apertura)) errores.push('El cierre debe ser posterior a la apertura.');
    if (Date.parse(eleccion.fecha_cierre) <= Date.now()) errores.push('La fecha de cierre ya pasó.');
  }

  const opciones = uno("SELECT COUNT(*) n FROM opciones WHERE eleccion_id = ? AND estado = 'ACTIVA'", id).n;
  if (opciones === 0) errores.push('No hay candidatos u opciones activas en el tarjetón.');
  else if (opciones === 1 && !reglas.votoEnBlanco) advertencias.push('Solo hay una opción y no se admite voto en blanco.');

  const presenciales = uno("SELECT COUNT(*) n FROM mesas WHERE eleccion_id = ? AND canal = 'PRESENCIAL'", id).n;
  const virtual = uno("SELECT COUNT(*) n FROM mesas WHERE eleccion_id = ? AND canal = 'VIRTUAL'", id).n;
  if (usaPresencial(eleccion.modalidad) && presenciales === 0) errores.push('La modalidad incluye voto presencial pero no hay mesas presenciales.');
  if (!usaPresencial(eleccion.modalidad) && presenciales > 0) errores.push('La modalidad es virtual pero hay mesas presenciales.');
  if (usaVirtual(eleccion.modalidad) && virtual === 0) errores.push('Falta la urna virtual.');
  if (usaPresencial(eleccion.modalidad)) {
    const sinJurado = bd.prepare(`SELECT m.nombre FROM mesas m WHERE m.eleccion_id = ? AND m.canal = 'PRESENCIAL'
      AND NOT EXISTS (SELECT 1 FROM asignaciones a WHERE a.mesa_id = m.id AND a.rol = 'JURADO' AND a.hasta IS NULL) LIMIT 6`).all(id);
    if (sinJurado.length) errores.push(`Hay mesas presenciales sin jurado asignado: ${sinJurado.slice(0, 5).map((m) => m.nombre).join(', ')}${sinJurado.length > 5 ? '…' : ''}.`);
  }

  const habilitados = uno('SELECT COUNT(*) n FROM votantes WHERE eleccion_id = ? AND habilitado = 1', id).n;
  if (habilitados === 0) errores.push('El padrón no tiene votantes habilitados.');
  if (usaVirtual(eleccion.modalidad)) {
    const sinTelefono = uno("SELECT COUNT(*) n FROM votantes WHERE eleccion_id = ? AND habilitado = 1 AND (telefono IS NULL OR telefono = '')", id).n;
    if (sinTelefono > 0) {
      const texto = `${sinTelefono} votante(s) habilitado(s) sin teléfono: no podrán recibir el código del canal virtual.`;
      (eleccion.modalidad === 'VIRTUAL' ? errores : advertencias).push(texto);
    }
  }
  if (usaPresencial(eleccion.modalidad) && reglas.mesaAsignadaObligatoria) {
    const sinMesa = uno('SELECT COUNT(*) n FROM votantes WHERE eleccion_id = ? AND habilitado = 1 AND mesa_id IS NULL', id).n;
    if (sinMesa > 0 && eleccion.modalidad === 'PRESENCIAL') errores.push(`La regla exige mesa asignada y ${sinMesa} votante(s) no la tienen.`);
    else if (sinMesa > 0) advertencias.push(`${sinMesa} votante(s) sin mesa asignada solo podrán votar por el canal virtual.`);
  }
  const auditores = uno("SELECT COUNT(*) n FROM asignaciones WHERE eleccion_id = ? AND rol = 'AUDITOR' AND hasta IS NULL", id).n;
  if (auditores === 0) advertencias.push('No hay auditores asignados.');

  return { errores, advertencias, lista: errores.length === 0 };
}

module.exports = { ESTADOS, EDITABLES, esEditable, MODALIDADES, usaPresencial, usaVirtual, revisarConfiguracion };
