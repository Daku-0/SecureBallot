/**
 * CHAIN OF RESPONSIBILITY — validación previa de la solicitud de voto (y de la de código).
 *
 * Cada eslabón comprueba UNA condición: si falla, detiene la solicitud con su código de
 * error; si pasa, la entrega al siguiente. El cliente (ServicioVotacion) arma la cadena
 * que corresponde a cada flujo y solo conoce el primer eslabón.
 *
 * Reglas de los eslabones:
 *  - sin auditoría ni persistencia: solo leen y normalizan;
 *  - conservan exactamente el orden, los códigos, los estados HTTP y los mensajes previos;
 *  - lo que normalizan o cargan (canal, documento, opción, mesa, votante, dispositivo) queda
 *    en la SolicitudVoto para el resto del proceso.
 * Fuera de la cadena (en el servicio): la verificación del código de un solo uso, la
 * elegibilidad silenciosa y la emisión del código, la Facade y la transacción del voto.
 */
const { HttpError } = require('../http-utils');
const { texto, enteroId } = require('../servicios/comun');
const { usaPresencial, usaVirtual } = require('../dominio/ciclo-vida');
const { estadoDe } = require('../dominio/estados-eleccion');
const { VOTO_BLANCO } = require('../../Semana08_Composite/mesa-votacion');

const RE_DOCUMENTO = /^[A-Za-z0-9-]{4,20}$/;
const RE_DISPOSITIVO = /^[\w-]{8,64}$/;

/** Lo que recorre la cadena: datos de partida y lo que cada eslabón normaliza o carga. */
class SolicitudVoto {
  constructor({ bd, eleccion, identidad = null, entrada = {} }) {
    this.bd = bd;
    this.eleccion = eleccion;
    this.reglas = JSON.parse(eleccion.reglas);
    this.identidad = identidad;
    this.entrada = entrada;
    // Valores normalizados/cargados por los eslabones
    this.canal = null;
    this.documento = null;
    this.opcion = null;
    this.mesa = null;
    this.votante = null;
    this.dispositivoId = null;
  }
}

/** Handler: mantiene el siguiente eslabón y ofrece pasarle la solicitud. */
class ValidadorVoto {
  #siguiente = null;

  establecerSiguiente(validador) {
    if (!(validador instanceof ValidadorVoto)) throw new Error('El siguiente eslabón debe ser un ValidadorVoto');
    this.#siguiente = validador;
    return validador; // permite encadenar: a.establecerSiguiente(b).establecerSiguiente(c)
  }

  get siguiente() { return this.#siguiente; }

  /** Cada eslabón concreto comprueba su condición y, si pasa, llama a pasarAlSiguiente(). */
  validar(_solicitud) { throw new Error('validar() debe implementarse'); }

  pasarAlSiguiente(solicitud) { return this.#siguiente ? this.#siguiente.validar(solicitud) : solicitud; }
}

// --- Eslabones concretos ----------------------------------------------------------------------

/** La elección está en un estado que recibe votos (lo decide el estado: patrón State). */
class EleccionRecibeVotos extends ValidadorVoto {
  validar(s) {
    if (!estadoDe(s.eleccion.estado).recibeVotos()) throw new HttpError(409, 'La elección no está recibiendo votos', 'VOTACION_NO_DISPONIBLE');
    return this.pasarAlSiguiente(s);
  }
}

/** Dentro del horario de la elección: [apertura, cierre). */
class DentroDelHorario extends ValidadorVoto {
  constructor({ ahora = () => Date.now() } = {}) { super(); this.ahora = ahora; }
  validar(s) {
    const t = this.ahora();
    if (t < Date.parse(s.eleccion.fecha_apertura) || t >= Date.parse(s.eleccion.fecha_cierre)) {
      throw new HttpError(409, 'La votación está fuera del horario de la elección', 'FUERA_DE_HORARIO');
    }
    return this.pasarAlSiguiente(s);
  }
}

/** El canal pedido es presencial o virtual; lo normaliza a PRESENCIAL | VIRTUAL. */
class CanalValido extends ValidadorVoto {
  validar(s) {
    const c = s.entrada.canal;
    s.canal = c === 'virtual' || c === 'VIRTUAL' ? 'VIRTUAL' : c === 'presencial' || c === 'PRESENCIAL' ? 'PRESENCIAL' : null;
    if (!s.canal) throw new HttpError(400, 'El canal debe ser presencial o virtual', 'CANAL_INVALIDO');
    return this.pasarAlSiguiente(s);
  }
}

/** Documento con formato válido (4 a 20 letras, números o guiones), sin espacios. */
class DocumentoValido extends ValidadorVoto {
  validar(s) {
    s.documento = texto(String(s.entrada.documento ?? ''), 21).replace(/\s/g, '');
    if (!RE_DOCUMENTO.test(s.documento)) throw new HttpError(400, 'El documento debe tener entre 4 y 20 letras, números o guiones', 'DOCUMENTO_INVALIDO');
    return this.pasarAlSiguiente(s);
  }
}

/** La opción está activa en el tarjetón, o es el voto en blanco si la regla lo admite. */
class OpcionEnTarjeton extends ValidadorVoto {
  validar(s) {
    const activas = new Set(s.bd.prepare("SELECT id FROM opciones WHERE eleccion_id = ? AND estado = 'ACTIVA'").all(s.eleccion.id).map((o) => String(o.id)));
    s.opcion = String(s.entrada.opcion ?? '');
    if (!(activas.has(s.opcion) || (s.opcion === VOTO_BLANCO && s.reglas.votoEnBlanco !== false))) {
      throw new HttpError(400, 'La opción marcada no está en el tarjetón', 'CANDIDATO_INVALIDO');
    }
    return this.pasarAlSiguiente(s);
  }
}

/** La modalidad de la elección incluye el canal indicado. */
class CanalHabilitado extends ValidadorVoto {
  constructor(canal) {
    super();
    if (!['PRESENCIAL', 'VIRTUAL'].includes(canal)) throw new Error('Canal no válido');
    this.canal = canal;
  }
  validar(s) {
    const habilitado = this.canal === 'PRESENCIAL' ? usaPresencial(s.eleccion.modalidad) : usaVirtual(s.eleccion.modalidad);
    if (!habilitado) throw new HttpError(409, `Esta elección no tiene canal ${this.canal === 'PRESENCIAL' ? 'presencial' : 'virtual'}`, 'CANAL_NO_DISPONIBLE');
    return this.pasarAlSiguiente(s);
  }
}

/** El voto presencial lo habilita un operador con sesión. */
class SesionDeOperador extends ValidadorVoto {
  validar(s) {
    if (!s.identidad?.operadorId) throw new HttpError(403, 'El voto presencial lo habilita el jurado de la mesa con su sesión', 'OPERACION_NO_PERMITIDA');
    return this.pasarAlSiguiente(s);
  }
}

/** Quien habilita es jurado vigente de ESTA mesa; carga la mesa. */
class JuradoDeLaMesa extends ValidadorVoto {
  validar(s) {
    const mesaId = enteroId(s.entrada.mesaId, 'Mesa');
    const asignado = s.bd.prepare("SELECT 1 FROM asignaciones WHERE eleccion_id = ? AND operador_id = ? AND rol = 'JURADO' AND mesa_id = ? AND hasta IS NULL")
      .get(s.eleccion.id, s.identidad.operadorId, mesaId);
    if (!asignado) {
      const esJurado = s.bd.prepare("SELECT 1 FROM asignaciones WHERE eleccion_id = ? AND operador_id = ? AND rol = 'JURADO' AND hasta IS NULL").get(s.eleccion.id, s.identidad.operadorId);
      if (!esJurado) throw new HttpError(403, 'Solo un jurado de la elección habilita votos presenciales', 'OPERACION_NO_PERMITIDA');
      throw new HttpError(403, 'Esta mesa no está asignada a tu cuenta de jurado', 'MESA_NO_ASIGNADA');
    }
    s.mesa = s.bd.prepare('SELECT * FROM mesas WHERE id = ? AND eleccion_id = ?').get(mesaId, s.eleccion.id);
    return this.pasarAlSiguiente(s);
  }
}

/** Con la regla «mesa asignada obligatoria», el votante registrado debe pertenecer a esta mesa; carga el votante. */
class MesaAsignadaSegunRegla extends ValidadorVoto {
  validar(s) {
    s.votante = s.bd.prepare('SELECT * FROM votantes WHERE eleccion_id = ? AND documento = ?').get(s.eleccion.id, s.documento);
    if (s.reglas.mesaAsignadaObligatoria && s.votante && s.votante.mesa_id !== s.mesa.id) {
      throw new HttpError(422, 'Este votante no está asignado a esta mesa', 'MESA_INCORRECTA');
    }
    return this.pasarAlSiguiente(s);
  }
}

/** El voto virtual identifica el dispositivo; lo normaliza. */
class DispositivoValido extends ValidadorVoto {
  validar(s) {
    s.dispositivoId = texto(String(s.entrada.dispositivoId ?? ''), 64);
    if (!RE_DISPOSITIVO.test(s.dispositivoId)) throw new HttpError(400, 'Falta el identificador del dispositivo', 'DISPOSITIVO_INVALIDO');
    return this.pasarAlSiguiente(s);
  }
}

// --- Armado de las cadenas ---------------------------------------------------------------------

/** Enlaza los eslabones en el orden dado y devuelve el primero. */
function armarCadena(...eslabones) {
  if (eslabones.length === 0) throw new Error('La cadena necesita al menos un eslabón');
  eslabones.reduce((anterior, actual) => anterior.establecerSiguiente(actual));
  return eslabones[0];
}

const normalizarCanal = (c) => (c === 'virtual' || c === 'VIRTUAL' ? 'VIRTUAL' : c === 'presencial' || c === 'PRESENCIAL' ? 'PRESENCIAL' : null);

/**
 * Cadena del voto: 5 eslabones comunes y los del canal pedido. Con un canal no válido la cadena
 * termina en CanalValido (que lo rechaza), después de comprobar estado y horario, como antes.
 */
function cadenaVoto(canalPedido, opciones = {}) {
  const comunes = [new EleccionRecibeVotos(), new DentroDelHorario(opciones), new CanalValido(), new DocumentoValido(), new OpcionEnTarjeton()];
  const canal = normalizarCanal(canalPedido);
  if (canal === 'PRESENCIAL') return armarCadena(...comunes, new CanalHabilitado('PRESENCIAL'), new SesionDeOperador(), new JuradoDeLaMesa(), new MesaAsignadaSegunRegla());
  if (canal === 'VIRTUAL') return armarCadena(...comunes, new CanalHabilitado('VIRTUAL'), new DispositivoValido());
  return armarCadena(...comunes);
}

/** Cadena de la solicitud de código (canal virtual): el canal se comprueba primero, como antes. */
function cadenaPedirCodigo(opciones = {}) {
  return armarCadena(new CanalHabilitado('VIRTUAL'), new EleccionRecibeVotos(), new DentroDelHorario(opciones), new DocumentoValido());
}

module.exports = {
  SolicitudVoto, ValidadorVoto,
  EleccionRecibeVotos, DentroDelHorario, CanalValido, DocumentoValido, OpcionEnTarjeton,
  CanalHabilitado, SesionDeOperador, JuradoDeLaMesa, MesaAsignadaSegunRegla, DispositivoValido,
  armarCadena, cadenaVoto, cadenaPedirCodigo,
};
