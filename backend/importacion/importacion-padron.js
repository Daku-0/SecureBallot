/**
 * TEMPLATE METHOD — clase concreta: importación del padrón.
 * Filas { documento, nombre, telefono, mesa }. Cada fila queda como NUEVO, ACTUALIZAR, OMITIR o ERROR.
 * La validación de una fila y el índice de mesas los aporta ServicioVotantes, que también los usa
 * en el registro y la edición individual.
 */
const { HttpError } = require('../http-utils');
const { ahoraISO } = require('../servicios/comun');
const { ImportacionTabular } = require('./importacion-tabular');

const MAX_FILAS_IMPORTACION = 50000;

class ImportacionPadron extends ImportacionTabular {
  /** @param {{validarVotante: (fila, indice) => {datos, errores}, indiceMesas: (eleccionId) => object}} dependencias */
  constructor({ validarVotante, indiceMesas, ...dependencias }) {
    super(dependencias);
    this.validarVotante = validarVotante;
    this.indiceMesas = indiceMesas;
  }

  permiso() { return { operacion: 'editarPadron', descripcion: 'modificar el padrón' }; }

  validarLote(filas) {
    if (!Array.isArray(filas) || filas.length === 0) throw new HttpError(400, 'El archivo no tiene filas', 'DATOS_INVALIDOS');
    if (filas.length > MAX_FILAS_IMPORTACION) throw new HttpError(413, `Máximo ${MAX_FILAS_IMPORTACION} filas por importación`, 'CUERPO_GRANDE');
  }

  prepararAnalisis(eleccion) {
    return {
      indice: this.indiceMesas(eleccion.id),
      existentes: new Map(this.bd.prepare('SELECT id, documento FROM votantes WHERE eleccion_id = ?').all(eleccion.id).map((f) => [f.documento, f.id])),
      vistos: new Map(), // documento -> primera fila del archivo en que aparece
    };
  }

  validarFila(fila, i, { indice, existentes, vistos }, { actualizarExistentes = false }) {
    const { datos, errores } = this.validarVotante(fila, indice);
    if (datos.documento && vistos.has(datos.documento)) errores.push(`Documento repetido en el archivo (fila ${vistos.get(datos.documento)})`);
    else if (datos.documento) vistos.set(datos.documento, i + 1);
    const existe = existentes.get(datos.documento);
    const accion = errores.length ? 'ERROR' : existe ? (actualizarExistentes ? 'ACTUALIZAR' : 'OMITIR') : 'NUEVO';
    return { fila: i + 1, documento: datos.documento, nombre: datos.nombre, accion, errores, datos, existe };
  }

  armarResumen(detalle, filas) {
    const cuenta = (a) => detalle.filter((d) => d.accion === a).length;
    return {
      total: filas.length, nuevos: cuenta('NUEVO'), actualizar: cuenta('ACTUALIZAR'), omitir: cuenta('OMITIR'), errores: cuenta('ERROR'),
      // Para la vista previa: todas las filas con error y una muestra del resto
      filasConError: detalle.filter((d) => d.accion === 'ERROR').slice(0, 500).map(({ fila, documento, nombre, errores }) => ({ fila, documento, nombre, errores })),
      muestra: detalle.filter((d) => d.accion !== 'ERROR').slice(0, 20).map(({ fila, documento, nombre, accion }) => ({ fila, documento, nombre, accion })),
    };
  }

  /** Con errores, confirmar exige omitirlos explícitamente. */
  admiteGuardar(resumen, { omitirErrores = false }) {
    if (resumen.errores && !omitirErrores) throw new HttpError(422, `Hay ${resumen.errores} fila(s) con errores: corrígelas u omítelas`, 'IMPORTACION_CON_ERRORES');
    return true;
  }

  guardar(eleccion, detalle) {
    const ahora = ahoraISO();
    const ins = this.bd.prepare('INSERT INTO votantes (eleccion_id, documento, nombre, telefono, mesa_id, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const upd = this.bd.prepare('UPDATE votantes SET nombre = ?, telefono = ?, mesa_id = ?, actualizado_en = ? WHERE id = ?');
    for (const d of detalle) {
      if (d.accion === 'NUEVO') ins.run(eleccion.id, d.datos.documento, d.datos.nombre, d.datos.telefono, d.datos.mesaId, ahora, ahora);
      if (d.accion === 'ACTUALIZAR') upd.run(d.datos.nombre, d.datos.telefono, d.datos.mesaId, ahora, d.existe);
    }
    return {};
  }

  mensajeAuditoria() { return 'Padron importado'; }

  datosAuditoria({ resumen: { total, nuevos, actualizar, omitir, errores } }) { return { total, nuevos, actualizar, omitir, errores }; }

  origen() { return 'padron'; }
}

module.exports = { ImportacionPadron, MAX_FILAS_IMPORTACION };
