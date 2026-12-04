/**
 * TEMPLATE METHOD — clase concreta: importación de la estructura.
 * Filas { ruta: 'Nivel:Nombre > Nivel:Nombre', mesas: número o 'A;B;C' }. El último nivel de la ruta
 * se marca como puesto físico. Con errores, confirmar devuelve la vista previa sin guardar.
 */
const { HttpError } = require('../http-utils');
const { texto } = require('../servicios/comun');
const { usaPresencial } = require('../dominio/ciclo-vida');
const { ImportacionTabular } = require('./importacion-tabular');

const MAX_FILAS_ESTRUCTURA = 20000;

class ImportacionEstructura extends ImportacionTabular {
  /** @param {{maxMesasPorLote: number}} dependencias */
  constructor({ maxMesasPorLote, ...dependencias }) {
    super(dependencias);
    this.maxMesasPorLote = maxMesasPorLote;
  }

  permiso() { return { operacion: 'editarEstructura', descripcion: 'modificar la estructura' }; }

  verificarEleccion(eleccion) {
    if (!usaPresencial(eleccion.modalidad)) throw new HttpError(409, 'La modalidad de la elección es virtual: no admite mesas presenciales', 'MODALIDAD_INCOMPATIBLE');
  }

  validarLote(filas) {
    if (!Array.isArray(filas) || filas.length === 0 || filas.length > MAX_FILAS_ESTRUCTURA) throw new HttpError(400, `Envía entre 1 y ${MAX_FILAS_ESTRUCTURA} filas`, 'DATOS_INVALIDOS');
  }

  /** Devuelve { fila, error } o { pasos, mesas }. */
  validarFila(f, i) {
    const pasos = texto(f?.ruta, 500).split('>').map((p) => p.trim()).filter(Boolean).map((p) => {
      const [nivel, ...resto] = p.split(':');
      return resto.length ? { nivel: texto(nivel, 40), nombre: texto(resto.join(':'), 80) } : { nivel: 'Unidad', nombre: texto(nivel, 80) };
    });
    const mesasTxt = String(f?.mesas ?? '').trim();
    const mesas = /^\d+$/.test(mesasTxt) ? Array.from({ length: Number(mesasTxt) }, (_, k) => `Mesa ${k + 1}`)
      : mesasTxt.split(';').map((m) => texto(m, 60)).filter(Boolean);
    if (pasos.length === 0 || pasos.some((p) => !p.nombre || !p.nivel)) return { fila: i + 1, error: 'Ruta vacía o mal formada' };
    if (mesas.length === 0 || mesas.length > this.maxMesasPorLote) return { fila: i + 1, error: `Indica de 1 a ${this.maxMesasPorLote} mesas` };
    return { pasos, mesas };
  }

  armarResumen(detalle, filas) {
    const plan = detalle.filter((d) => !d.error);
    return { filas: filas.length, validas: plan.length, errores: detalle.filter((d) => d.error), mesas: plan.reduce((s, p) => s + p.mesas.length, 0) };
  }

  /** Con errores, confirmar no guarda: devuelve la vista previa. */
  admiteGuardar(resumen) { return resumen.errores.length === 0; }

  guardar(eleccion, detalle) {
    const buscar = this.bd.prepare('SELECT id FROM nodos WHERE eleccion_id = ? AND IFNULL(padre_id, 0) = ? AND nombre = ?');
    const insNodo = this.bd.prepare('INSERT INTO nodos (eleccion_id, padre_id, nombre, nivel, es_puesto) VALUES (?, ?, ?, ?, ?)');
    const insMesa = this.bd.prepare("INSERT OR IGNORE INTO mesas (eleccion_id, nodo_id, nombre, canal) VALUES (?, ?, ?, 'PRESENCIAL')");
    let creadas = 0;
    for (const { pasos, mesas } of detalle) {
      let padre = null;
      pasos.forEach((p, k) => {
        const existente = buscar.get(eleccion.id, padre ?? 0, p.nombre);
        padre = existente ? existente.id : Number(insNodo.run(eleccion.id, padre, p.nombre, p.nivel, k === pasos.length - 1 ? 1 : 0).lastInsertRowid);
      });
      for (const m of mesas) creadas += Number(insMesa.run(eleccion.id, padre, m).changes);
    }
    return { mesasCreadas: creadas };
  }

  mensajeAuditoria() { return 'Estructura importada'; }

  datosAuditoria({ filas, guardado }) { return { filas: filas.length, mesasCreadas: guardado.mesasCreadas }; }

  origen() { return 'estructura'; }
}

module.exports = { ImportacionEstructura, MAX_FILAS_ESTRUCTURA };
