/**
 * TEMPLATE METHOD — proceso común de importación tabular (padrón, estructura, ...).
 *
 * importar() es el método plantilla: fija el orden de los pasos y no se redefine.
 * Las subclases implementan solo los pasos propios de su tipo de importación.
 *
 *   1. transacción (todo o nada: guardado, auditoría y notificación)
 *   2. autorizar             común: contexto de la elección + permiso de la subclase + elección editable
 *   3. verificarEleccion     gancho: precondición propia de la elección (por defecto ninguna)
 *   4. validarLote           abstracto: cantidad de filas, con los límites y errores de cada tipo
 *   5. prepararAnalisis      gancho: datos que necesita el análisis de las filas (por defecto {})
 *   6. validarFila           abstracto: una entrada del detalle por fila (bucle común)
 *   7. armarResumen          abstracto: el resumen que se muestra en la vista previa
 *   8. sin «confirmar»       común: devuelve la vista previa; no guarda, no audita, no notifica
 *   9. admiteGuardar         abstracto: qué pasa si hay errores al confirmar (lanzar o volver a la vista previa)
 *  10. guardar               abstracto: persiste y devuelve datos extra del resultado
 *  11. auditar               común: mensajeAuditoria() + datosAuditoria()
 *  12. notificar             común: CONFIGURACION_MODIFICADA con el origen() de la subclase (patrón Observer)
 *  13. resultado             común: resumen + datos de guardar + confirmada: true
 */
const { EVENTOS, crearEvento } = require('../eventos/publicador-eventos');
const { exigirEditable } = require('../servicios/comun');
const { exigir } = require('../dominio/permisos');

const abstracto = (nombre) => { throw new Error(`${nombre}() debe implementarse en la subclase`); };

class ImportacionTabular {
  constructor({ bd, auditoria, elecciones, eventos }) {
    if (new.target === ImportacionTabular) throw new Error('ImportacionTabular es abstracta: usa una subclase');
    // El método plantilla no se redefine en ninguna subclase de la jerarquía
    for (let p = Object.getPrototypeOf(this); p && p !== ImportacionTabular.prototype; p = Object.getPrototypeOf(p)) {
      if (Object.hasOwn(p, 'importar')) throw new Error(`${p.constructor.name} no puede redefinir importar(): es el método plantilla`);
    }
    this.bd = bd;
    this.auditoria = auditoria;
    this.elecciones = elecciones;
    this.eventos = eventos;
  }

  /** Método plantilla. */
  importar(eleccionId, filas, opciones = {}, identidad = null) {
    return this.bd.transaccion(() => {
      const eleccion = this.autorizar(eleccionId, identidad);
      this.verificarEleccion(eleccion);
      this.validarLote(filas);
      const contexto = this.prepararAnalisis(eleccion, opciones);
      const detalle = filas.map((fila, i) => this.validarFila(fila, i, contexto, opciones));
      const resumen = this.armarResumen(detalle, filas);
      const vistaPrevia = { ...resumen, confirmada: false };
      if (!opciones.confirmar) return vistaPrevia;
      if (!this.admiteGuardar(resumen, opciones)) return vistaPrevia;
      const guardado = this.guardar(eleccion, detalle, opciones) ?? {};
      this.auditoria.registrar('INFO', this.mensajeAuditoria(), this.datosAuditoria({ resumen, guardado, filas }));
      this.eventos.notificar(crearEvento(EVENTOS.CONFIGURACION_MODIFICADA, eleccion, { origen: this.origen() }));
      return { ...resumen, ...guardado, confirmada: true };
    });
  }

  // --- Paso común ------------------------------------------------------------------------------
  autorizar(eleccionId, identidad) {
    const { operacion, descripcion } = this.permiso();
    const { eleccion, acciones } = this.elecciones.contextoOperador(eleccionId, identidad);
    exigir(acciones, operacion, descripcion);
    exigirEditable(eleccion);
    return eleccion;
  }

  // --- Ganchos con comportamiento por defecto ----------------------------------------------------
  verificarEleccion(_eleccion) {}
  prepararAnalisis(_eleccion, _opciones) { return {}; }

  // --- Pasos abstractos --------------------------------------------------------------------------
  /** @returns {{operacion: string, descripcion: string}} */
  permiso() { return abstracto('permiso'); }
  validarLote(_filas) { return abstracto('validarLote'); }
  validarFila(_fila, _indice, _contexto, _opciones) { return abstracto('validarFila'); }
  armarResumen(_detalle, _filas) { return abstracto('armarResumen'); }
  admiteGuardar(_resumen, _opciones) { return abstracto('admiteGuardar'); }
  guardar(_eleccion, _detalle, _opciones) { return abstracto('guardar'); }
  mensajeAuditoria() { return abstracto('mensajeAuditoria'); }
  datosAuditoria(_resultado) { return abstracto('datosAuditoria'); }
  origen() { return abstracto('origen'); }
}

module.exports = { ImportacionTabular };
