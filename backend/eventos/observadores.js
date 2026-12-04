/**
 * OBSERVER — observadores concretos de los eventos de la elección.
 * Cada uno tiene una sola reacción; los servicios que publican no los conocen.
 */
const { ObservadorEleccion } = require('./publicador-eventos');
const { invalidarRevision } = require('../servicios/comun');

/**
 * CONFIGURACION_MODIFICADA → la revisión que dejó la elección como CONFIGURADA ya no describe
 * lo que hay: el estado decide la reacción (State: alModificarConfiguracion) y, si corresponde,
 * vuelve a BORRADOR dejando constancia en la auditoría.
 */
class InvalidadorRevision extends ObservadorEleccion {
  constructor(bd, auditoria) { super(); this.bd = bd; this.auditoria = auditoria; }
  actualizar(evento) { invalidarRevision(this.bd, this.auditoria, evento.eleccion); }
}

/** MESA_CERRADA → si era la última mesa abierta de una elección en curso, la elección se cierra. */
class CierreAutomaticoEleccion extends ObservadorEleccion {
  constructor(elecciones) { super(); this.elecciones = elecciones; }
  actualizar(evento) { this.elecciones.cerrarSiNoQuedanMesas(evento.eleccion.id); }
}

module.exports = { InvalidadorRevision, CierreAutomaticoEleccion };
