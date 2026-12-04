/**
 * OBSERVER — publicador de eventos de una elección (Subject), interfaz de los observadores
 * y catálogo de eventos.
 *
 * Los servicios anuncian lo que ocurrió (notificar) sin conocer a quién le interesa; los
 * observadores se suscriben una sola vez en la raíz de composición (crearServicios).
 *
 * Garantías:
 *  - Notificación SÍNCRONA y en el orden de suscripción.
 *  - Solo dentro de la transacción de la operación que publica: si un observador falla,
 *    el error se propaga y la transacción completa se revierte (no quedan operaciones a medias).
 *  - Sin suscripciones duplicadas y con límite de reentrada (un observador que publica otro
 *    evento no puede provocar una cadena infinita).
 *  - Los eventos son inmutables y solo describen hechos de configuración y cierre: ninguno
 *    modifica votos, participación ni auditoría.
 */

/** Catálogo cerrado de eventos. */
const EVENTOS = Object.freeze({
  // Se modificó la configuración (datos, estructura, candidatos o padrón) de una elección editable
  CONFIGURACION_MODIFICADA: 'CONFIGURACION_MODIFICADA',
  // Un jurado o el administrador cerró una mesa
  MESA_CERRADA: 'MESA_CERRADA',
});

const MAX_REENTRADA = 3;

/** Observer: lo implementa cada interesado en los eventos de la elección. */
class ObservadorEleccion {
  /** @param {{tipo: string, eleccion: object, datos: object}} _evento */
  actualizar(_evento) { throw new Error('actualizar() debe implementarse'); }
}

/**
 * Crea un evento inmutable. `eleccion` es la fila de la elección que se está operando: se pasa
 * la misma referencia para que una reacción (por ejemplo, volver a borrador) quede reflejada en
 * quien publicó, como antes.
 */
function crearEvento(tipo, eleccion, datos = {}) {
  if (!Object.values(EVENTOS).includes(tipo)) throw new Error(`Evento desconocido: ${tipo}`);
  if (!eleccion?.id) throw new Error('El evento requiere la elección');
  return Object.freeze({ tipo, eleccion, datos: Object.freeze({ ...datos }) });
}

/** Subject. */
class PublicadorEventosEleccion {
  #suscripciones = new Map(); // tipo -> [observadores] en orden de suscripción
  #profundidad = 0;

  /** @param {{enTransaccion: () => boolean}} bd conexión, para exigir que la notificación ocurra dentro de una transacción */
  constructor(bd) {
    if (typeof bd?.enTransaccion !== 'function') throw new Error('El publicador requiere la conexión a la base');
    this.bd = bd;
  }

  suscribir(tipo, observador) {
    if (!Object.values(EVENTOS).includes(tipo)) throw new Error(`Evento desconocido: ${tipo}`);
    if (typeof observador?.actualizar !== 'function') throw new Error('El observador debe implementar actualizar(evento)');
    const lista = this.#suscripciones.get(tipo) || [];
    if (lista.includes(observador)) throw new Error(`El observador ya está suscrito a ${tipo}`);
    this.#suscripciones.set(tipo, [...lista, observador]);
    return () => this.desuscribir(tipo, observador);
  }

  desuscribir(tipo, observador) {
    const lista = this.#suscripciones.get(tipo) || [];
    this.#suscripciones.set(tipo, lista.filter((o) => o !== observador));
  }

  /** Observadores suscritos a un tipo (copia, en orden). */
  observadores(tipo) { return [...(this.#suscripciones.get(tipo) || [])]; }

  /**
   * Notifica a los observadores del tipo del evento, en orden. Un error de un observador
   * detiene la notificación y se propaga a la operación, que se revierte con su transacción.
   */
  notificar(evento) {
    if (!Object.isFrozen(evento) || !Object.values(EVENTOS).includes(evento.tipo)) throw new Error('Evento no válido: créalo con crearEvento()');
    if (!this.bd.enTransaccion()) throw new Error(`El evento ${evento.tipo} debe publicarse dentro de la transacción de la operación`);
    if (this.#profundidad >= MAX_REENTRADA) throw new Error(`Demasiados eventos encadenados al publicar ${evento.tipo}`);
    this.#profundidad += 1;
    try {
      for (const observador of this.observadores(evento.tipo)) observador.actualizar(evento);
    } finally {
      this.#profundidad -= 1;
    }
  }
}

module.exports = { EVENTOS, ObservadorEleccion, PublicadorEventosEleccion, crearEvento };
