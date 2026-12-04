/**
 * Reglas configurables de una elección (columna elecciones.reglas, JSON).
 * Solo se admiten estas claves, con estos tipos y límites.
 */
const { HttpError } = require('../http-utils');

const REGLAS_POR_DEFECTO = Object.freeze({
  votoEnBlanco: true,              // el tarjetón incluye la opción «voto en blanco»
  mesaAsignadaObligatoria: false,  // presencial: el votante solo vota en la mesa que tiene asignada en el padrón
  otpMinutos: 5,                   // vigencia del código del canal virtual
  otpMaxIntentos: 5,               // intentos fallidos antes de invalidar el código
  otpMaxEmisiones: 3,              // códigos por votante cada 15 minutos
  condiciones: '',                 // texto libre: condiciones del proceso (se muestra, no se interpreta)
});

const ENTERO = (min, max) => (v) => Number.isInteger(v) && v >= min && v <= max;
const VALIDADORES = {
  votoEnBlanco: (v) => typeof v === 'boolean',
  mesaAsignadaObligatoria: (v) => typeof v === 'boolean',
  otpMinutos: ENTERO(1, 30),
  otpMaxIntentos: ENTERO(1, 10),
  otpMaxEmisiones: ENTERO(1, 10),
  condiciones: (v) => typeof v === 'string' && v.length <= 2000,
};

function normalizarReglas(entrada = {}, base = REGLAS_POR_DEFECTO) {
  if (entrada === null || typeof entrada !== 'object' || Array.isArray(entrada)) {
    throw new HttpError(400, 'Las reglas deben ser un objeto', 'REGLAS_INVALIDAS');
  }
  const reglas = { ...REGLAS_POR_DEFECTO, ...base };
  for (const [clave, valor] of Object.entries(entrada)) {
    if (!VALIDADORES[clave]) throw new HttpError(400, `Regla desconocida: ${clave}`, 'REGLAS_INVALIDAS');
    if (!VALIDADORES[clave](valor)) throw new HttpError(400, `Valor no válido para la regla ${clave}`, 'REGLAS_INVALIDAS');
    reglas[clave] = valor;
  }
  return reglas;
}

const leerReglas = (texto) => ({ ...REGLAS_POR_DEFECTO, ...JSON.parse(texto || '{}') });

module.exports = { REGLAS_POR_DEFECTO, normalizarReglas, leerReglas };
