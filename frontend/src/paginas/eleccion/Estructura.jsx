import { useState } from 'react';
import { useApi } from '../../estado/sesion.jsx';
import { useEleccion } from '../../estado/eleccion.jsx';
import { useCarga } from '../../estado/useCarga.js';
import { useOperacion } from '../../estado/useOperacion.js';
import { leerArchivoTabular } from '../../utilidades/archivos.js';
import Aviso from '../../componentes/Aviso.jsx';
import MensajeError from '../../componentes/MensajeError.jsx';
import ResultadoOperacion from '../../componentes/ResultadoOperacion.jsx';

/** Nodo del árbol: unidad (seleccionable) o mesa. */
function Nodo({ nodo, seleccion, onSeleccionar, editable, onEliminarMesa }) {
  if (nodo.tipo === 'mesa') {
    return (
      <li className="nodo nodo-mesa">
        <span className="nodo-nombre">{nodo.nombre}</span>
        <span className="nodo-nivel">{nodo.virtual ? 'Urna virtual' : 'Mesa'}</span>
        {!nodo.virtual && <span className={nodo.jurados ? 'nota' : 'etiqueta-alerta'}>{nodo.jurados ? `${nodo.jurados} jurado(s)` : 'Sin jurado'}</span>}
        {!nodo.virtual && <span className="nota">{nodo.votantes} votante(s)</span>}
        <span className={nodo.cerrada ? 'estado estado-cerrada' : 'estado estado-abierta'}>{nodo.cerrada ? 'Cerrada' : 'Abierta'}</span>
        {editable && !nodo.virtual && <button type="button" className="boton boton-secundario boton-chico" onClick={() => onEliminarMesa(nodo)} aria-label={`Eliminar ${nodo.nombre}`}>Eliminar</button>}
      </li>
    );
  }
  return (
    <li className="nodo">
      <button type="button" className={seleccion === nodo.id ? 'nodo-boton nodo-seleccionado' : 'nodo-boton'} onClick={() => onSeleccionar(nodo)} aria-pressed={seleccion === nodo.id}>
        <span className="nodo-nombre">{nodo.nombre}</span> <span className="nodo-nivel">{nodo.nivel}{nodo.esPuesto ? ' · puesto físico' : ''}</span>
      </button>
      {nodo.hijos.length > 0 && (
        <ul>{nodo.hijos.map((h) => <Nodo key={`${h.tipo}-${h.id}`} nodo={h} seleccion={seleccion} onSeleccionar={onSeleccionar} editable={editable} onEliminarMesa={onEliminarMesa} />)}</ul>
      )}
    </li>
  );
}

/**
 * Estructura electoral configurable: niveles libres (universidad, sede, municipio,
 * puesto...), puestos físicos, mesas presenciales y urna virtual.
 */
export default function Estructura() {
  const api = useApi();
  const { eleccion, puede } = useEleccion();
  const arbol = useCarga(() => api.estructura(eleccion.id), [api, eleccion.id, eleccion.estado]);
  const op = useOperacion({ alTerminar: () => arbol.recargar() });
  const editable = puede('editarEstructura');
  const presencial = eleccion.modalidad !== 'VIRTUAL';
  const [sel, setSel] = useState(null); // unidad seleccionada (null = raíz)
  const [unidad, setUnidad] = useState({ nombre: '', nivel: '', esPuesto: false });
  const [lote, setLote] = useState({ cantidad: 1, prefijo: 'Mesa', desde: 1 });
  const [renombre, setRenombre] = useState('');
  const [importacion, setImportacion] = useState(null);
  const [errorArchivo, setErrorArchivo] = useState('');

  const crearUnidad = (e) => { e.preventDefault(); op.ejecutar('unidad', () => api.crearNodo(eleccion.id, { ...unidad, padreId: sel?.id ?? null })).then((r) => r.ok && setUnidad({ nombre: '', nivel: unidad.nivel, esPuesto: unidad.esPuesto })); };
  const crearMesas = (e) => { e.preventDefault(); op.ejecutar('mesas', () => api.crearMesas(eleccion.id, { nodoId: sel?.id ?? null, cantidad: Number(lote.cantidad), prefijo: lote.prefijo, desde: Number(lote.desde) })); };
  const renombrar = (e) => { e.preventDefault(); op.ejecutar('renombrar', () => api.editarNodo(eleccion.id, sel.id, { nombre: renombre })).then((r) => r.ok && setSel({ ...sel, nombre: renombre })); };
  const eliminarUnidad = () => op.ejecutar('eliminar', () => api.eliminarNodo(eleccion.id, sel.id)).then((r) => r.ok && setSel(null));
  const eliminarMesa = (m) => op.ejecutar('mesa', () => api.eliminarMesa(eleccion.id, m.id));

  async function cargarArchivo(e) {
    setErrorArchivo(''); setImportacion(null);
    const archivo = e.target.files?.[0];
    if (!archivo) return;
    try {
      const filas = (await leerArchivoTabular(archivo)).map((f) => ({ ruta: f.ruta, mesas: f.mesas }));
      const r = await api.importarEstructura(eleccion.id, filas, false);
      if (r.ok) setImportacion({ filas, previa: r.datos }); else setErrorArchivo(r.mensaje || 'No se pudo validar el archivo');
    } catch (error) { setErrorArchivo(error.message); }
    e.target.value = '';
  }
  const confirmarImportacion = () => op.ejecutar('importar', () => api.importarEstructura(eleccion.id, importacion.filas, true)).then((r) => r.ok && setImportacion(null));

  const raiz = arbol.datos;
  return (
    <div className="cuerpo">
      {!editable && <Aviso>{['BORRADOR', 'CONFIGURADA'].includes(eleccion.estado) ? 'Solo el administrador electoral modifica la estructura.' : 'La elección ya se inició: la estructura está bloqueada.'}</Aviso>}
      <MensajeError respuesta={arbol.fallo} porDefecto="No se pudo cargar la estructura" />
      <ResultadoOperacion fallo={op.fallo} exito={op.exito} porDefecto="No se pudo completar la operación" />
      <div className="columnas">
        <section className="panel columna-principal" aria-labelledby="titulo-arbol">
          <div className="panel-cabecera">
            <h2 id="titulo-arbol">Estructura electoral</h2>
            {editable && <button type="button" className={sel ? 'boton boton-secundario boton-chico' : 'boton boton-chico'} onClick={() => setSel(null)}>Trabajar en la raíz</button>}
          </div>
          <p className="nota">Los niveles son libres: universidad → sede → edificio → mesa, departamento → municipio → puesto → mesa, o solo una lista de mesas. Selecciona una unidad para agregarle subdivisiones o mesas.</p>
          {raiz && raiz.hijos.length === 0 && <p className="nota">Aún no hay unidades ni mesas.</p>}
          {raiz && <ul className="arbol">{raiz.hijos.map((h) => <Nodo key={`${h.tipo}-${h.id}`} nodo={h} seleccion={sel?.id} editable={editable} onEliminarMesa={eliminarMesa} onSeleccionar={(n) => { setSel(n); setRenombre(n.nombre); }} />)}</ul>}
        </section>

        {editable && (
          <aside className="columna-lateral">
            <section className="panel" aria-labelledby="titulo-donde">
              <h2 id="titulo-donde">{sel ? `En «${sel.nombre}»` : 'En la raíz'}</h2>
              <form className="campos" onSubmit={crearUnidad}>
                <h3>Agregar subdivisión</h3>
                <label className="campo"><span>Nivel</span><input value={unidad.nivel} required maxLength={40} placeholder="Sede, Municipio, Puesto…" onChange={(e) => setUnidad({ ...unidad, nivel: e.target.value })} /></label>
                <label className="campo"><span>Nombre</span><input value={unidad.nombre} required maxLength={80} onChange={(e) => setUnidad({ ...unidad, nombre: e.target.value })} /></label>
                <label className="radio"><input type="checkbox" checked={unidad.esPuesto} onChange={(e) => setUnidad({ ...unidad, esPuesto: e.target.checked })} /> Es un puesto físico de votación</label>
                <button type="submit" className="boton boton-secundario" disabled={op.ocupada}>Agregar unidad</button>
              </form>
              {presencial ? (
                <form className="campos" onSubmit={crearMesas}>
                  <h3>Agregar mesas presenciales</h3>
                  <div className="fila fila-formulario">
                    <label className="campo"><span>Cantidad</span><input type="number" min={1} max={500} value={lote.cantidad} onChange={(e) => setLote({ ...lote, cantidad: e.target.value })} /></label>
                    <label className="campo"><span>Prefijo</span><input value={lote.prefijo} maxLength={40} onChange={(e) => setLote({ ...lote, prefijo: e.target.value })} /></label>
                    <label className="campo"><span>Desde el número</span><input type="number" min={0} value={lote.desde} onChange={(e) => setLote({ ...lote, desde: e.target.value })} /></label>
                  </div>
                  <button type="submit" className="boton boton-secundario" disabled={op.ocupada}>Crear mesas</button>
                </form>
              ) : <p className="nota">Elección virtual: no hay mesas presenciales; los votos van a la urna virtual.</p>}
              {sel && (
                <form className="campos" onSubmit={renombrar}>
                  <h3>Unidad seleccionada</h3>
                  <label className="campo"><span>Nombre</span><input value={renombre} required maxLength={80} onChange={(e) => setRenombre(e.target.value)} /></label>
                  <div className="fila">
                    <button type="submit" className="boton boton-secundario boton-chico" disabled={op.ocupada}>Renombrar</button>
                    <button type="button" className="boton boton-peligro boton-chico" disabled={op.ocupada} onClick={eliminarUnidad}>Eliminar unidad</button>
                  </div>
                  <small>Solo se elimina una unidad vacía (sin subdivisiones ni mesas).</small>
                </form>
              )}
            </section>
            {presencial && (
              <section className="panel" aria-labelledby="titulo-importar-estructura">
                <h2 id="titulo-importar-estructura">Importar estructura</h2>
                <p className="nota">Archivo CSV o Excel con las columnas <code>ruta</code> y <code>mesas</code>. Ruta: <code>Departamento:Santander &gt; Municipio:Girón &gt; Puesto:Escuela 1</code>; mesas: una cantidad (<code>12</code>) o nombres separados por punto y coma. Se valida antes de guardar.</p>
                <input type="file" accept=".csv,.xlsx,.txt" aria-label="Archivo de estructura" onChange={cargarArchivo} />
                {errorArchivo && <Aviso tipo="error">{errorArchivo}</Aviso>}
                {importacion && (
                  <div className="campos">
                    <p>{importacion.previa.validas} de {importacion.previa.filas} fila(s) válidas · {importacion.previa.mesas} mesa(s).</p>
                    {importacion.previa.errores.length > 0 && <ul className="lista-revision lista-errores">{importacion.previa.errores.slice(0, 20).map((x) => <li key={x.fila}>Fila {x.fila}: {x.error}</li>)}</ul>}
                    <div className="fila">
                      <button type="button" className="boton" disabled={op.ocupada || importacion.previa.errores.length > 0} onClick={confirmarImportacion}>Confirmar importación</button>
                      <button type="button" className="boton boton-secundario" onClick={() => setImportacion(null)}>Descartar</button>
                    </div>
                  </div>
                )}
              </section>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
