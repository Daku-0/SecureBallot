/**
 * STATE — contexto: el ciclo de vida de UNA elección.
 *
 * Envuelve la fila de la elección y delega en su estado actual (estados-eleccion.js)
 * todas las decisiones que dependen del estado. Es el ÚNICO punto del código que
 * cambia elecciones.estado: pide al estado actual el destino de la operación (si no
 * la admite, la rechaza con TRANSICION_NO_PERMITIDA), lo guarda y deja el evento en la
 * auditoría con el estado de origen y el de destino.
 *
 * Las condiciones que dependen de datos (revisión de la configuración, fechas, mesas
 * abiertas, escrutinio consistente) y los permisos por rol siguen en los servicios; el
 * trigger elecciones_transicion de la base sigue rechazando cualquier transición no
 * permitida aunque alguien salte la aplicación.
 */
const { estadoDe } = require('./estados-eleccion');

class CicloVidaEleccion {
  /** @param {object} eleccion fila de la tabla elecciones (se actualiza su campo estado al transitar) */
  constructor(eleccion) {
    this.eleccion = eleccion;
    this.estado = estadoDe(eleccion.estado);
  }

  /** Operaciones del ciclo de vida que ofrece el estado actual a estos roles. */
  operaciones(roles) { return this.estado.operaciones(roles, this.eleccion); }

  esEditable() { return this.estado.esEditable(); }
  recibeVotos() { return this.estado.recibeVotos(); }

  /**
   * Aplica una transición: valida con el estado actual, persiste el nuevo estado y audita.
   * @param {string} operacion  nombre de la transición (configurar, iniciar, cerrar, escrutar, publicar, cancelar, archivar...)
   * @param {{bd, auditoria, evento: string, contexto?: object, nivel?: string, registrarOrigenYDestino?: boolean}} opciones
   * @returns {import('./estados-eleccion').EstadoEleccion} el nuevo estado
   */
  transitar(operacion, { bd, auditoria, evento, contexto = {}, nivel = 'INFO', registrarOrigenYDestino = true }) {
    const origen = this.estado;
    const destino = origen.siguiente(operacion); // lanza si el estado actual no admite la operación
    bd.prepare('UPDATE elecciones SET estado = ?, actualizada_en = ? WHERE id = ?').run(destino.clave, new Date().toISOString(), this.eleccion.id);
    auditoria.registrar(nivel, evento, registrarOrigenYDestino ? { desde: origen.clave, hasta: destino.clave, ...contexto } : contexto);
    this.eleccion.estado = destino.clave;
    this.estado = destino;
    return destino;
  }
}

module.exports = { CicloVidaEleccion };
