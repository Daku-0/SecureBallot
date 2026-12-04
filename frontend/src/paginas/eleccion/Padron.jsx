import { useEffect, useState } from 'react';
import { useApi } from '../../estado/sesion.jsx';
import { useEleccion } from '../../estado/eleccion.jsx';
import { useCarga } from '../../estado/useCarga.js';
import { useOperacion } from '../../estado/useOperacion.js';
import { leerArchivoTabular } from '../../utilidades/archivos.js';
import { fechaHora } from '../../contexto.js';
import Aviso from '../../componentes/Aviso.jsx';
import MensajeError from '../../componentes/MensajeError.jsx';
import ResultadoOperacion from '../../componentes/ResultadoOperacion.jsx';

const VACIO = { documento: '', nombre: '', telefono: '', mesaId: '' };
const PLANTILLA = 'documento,nombre,telefono,mesa\n1000000001,Nombre Apellido,+573001234567,Sede Centro > Edificio A > Mesa 1\n';

/** Importación del padrón en dos pasos: vista previa validada por el servidor y confirmación. */
function Importacion({ eleccionId, onTerminar }) {
  const api = useApi();
  const [filas, setFilas] = useState(null);
  const [previa, setPrevia] = useState(null);
  const [opciones, setOpciones] = useState({ actualizarExistentes: false, omitirErrores: false });
  const [error, setError] = useState('');
  const [trabajando, setTrabajando] = useState(false);

  async function validar(f, ops = opciones) {
    setTrabajando(true); setError('');
    const r = await api.importarVotantes(eleccionId, f, { confirmar: false, actualizarExistentes: ops.actualizarExistentes });
    setTrabajando(false);
    if (r.ok) setPrevia(r.datos); else setError(r.mensaje || 'No se pudo validar el archivo');
  }
  async function cargar(e) {
    setPrevia(null); setFilas(null); setError('');
    const archivo = e.target.files?.[0];
    if (!archivo) return;
    try {
      const leidas = (await leerArchivoTabular(archivo)).map((f) => ({ documento: f.documento, nombre: f.nombre, telefono: f.telefono, mesa: f.mesa }));
      if (leidas.length === 0) { setError('El archivo no tiene filas de datos (la primera fila debe ser la cabecera).'); return; }
      setFilas(leidas);
      await validar(leidas);
    } catch (err) { setError(err.message); }
    e.target.value = '';
  }
  async function confirmar() {
    setTrabajando(true); setError('');
    const r = await api.importarVotantes(eleccionId, filas, { confirmar: true, ...opciones });
    setTrabajando(false);
    if (r.ok) { setFilas(null); setPrevia(null); onTerminar(`Padrón importado: ${r.datos.nuevos} nuevo(s), ${r.datos.actualizar} actualizado(s).`); } else setError(r.mensaje || 'No se pudo importar');
  }
  const descargarPlantilla = () => {
    const url = URL.createObjectURL(new Blob([PLANTILLA], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = 'plantilla-padron.csv'; a.click(); URL.revokeObjectURL(url);
  };

  return (
    <section className="panel" aria-labelledby="titulo-importar">
      <h2 id="titulo-importar">Importar padrón (CSV o Excel)</h2>
      <p className="nota">Columnas: <code>documento</code>, <code>nombre</code>, <code>telefono</code> (formato internacional, necesario para el canal virtual) y <code>mesa</code> (opcional: nombre único o ruta <code>Unidad &gt; … &gt; Mesa</code>). Primero se valida todo en el servidor; nada se guarda hasta confirmar.</p>
      <div className="fila">
        <input type="file" accept=".csv,.xlsx,.txt" aria-label="Archivo del padrón" onChange={cargar} disabled={trabajando} />
        <button type="button" className="boton boton-secundario boton-chico" onClick={descargarPlantilla}>Descargar plantilla CSV</button>
      </div>
      {error && <Aviso tipo="error">{error}</Aviso>}
      {trabajando && <p className="nota" role="status">Procesando…</p>}
      {previa && (
        <div className="campos">
          <dl className="resumen">
            <div><dt>Filas</dt><dd>{previa.total}</dd></div>
            <div><dt>Nuevos</dt><dd>{previa.nuevos}</dd></div>
            <div><dt>Ya existentes</dt><dd>{previa.actualizar + previa.omitir} ({opciones.actualizarExistentes ? 'se actualizan' : 'se omiten'})</dd></div>
            <div><dt>Con errores</dt><dd className={previa.errores ? 'cifra-peligro' : ''}>{previa.errores}</dd></div>
          </dl>
          {previa.filasConError.length > 0 && (
            <div className="tabla-scroll">
              <table>
                <thead><tr><th>Fila</th><th>Documento</th><th>Nombre</th><th>Problema</th></tr></thead>
                <tbody>{previa.filasConError.map((f) => <tr key={f.fila}><td>{f.fila + 1}</td><td>{f.documento || '—'}</td><td>{f.nombre || '—'}</td><td>{f.errores.join('. ')}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          <label className="radio"><input type="checkbox" checked={opciones.actualizarExistentes} onChange={(e) => { const o = { ...opciones, actualizarExistentes: e.target.checked }; setOpciones(o); validar(filas, o); }} /> Actualizar los documentos que ya están en el padrón</label>
          {previa.errores > 0 && <label className="radio"><input type="checkbox" checked={opciones.omitirErrores} onChange={(e) => setOpciones({ ...opciones, omitirErrores: e.target.checked })} /> Importar las filas válidas y omitir las {previa.errores} con errores</label>}
          <div className="fila">
            <button type="button" className="boton" disabled={trabajando || (previa.errores > 0 && !opciones.omitirErrores) || (previa.nuevos + previa.actualizar === 0)} onClick={confirmar}>Confirmar importación</button>
            <button type="button" className="boton boton-secundario" onClick={() => { setPrevia(null); setFilas(null); }}>Descartar</button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Padrón electoral de la elección. */
export default function Padron() {
  const api = useApi();
  const { eleccion, puede } = useEleccion();
  const editable = puede('editarPadron');
  const enCurso = puede('inhabilitarVotante');
  const [filtros, setFiltros] = useState({ q: '', mesa: '', participacion: '', pagina: 1 });
  const [busqueda, setBusqueda] = useState('');
  useEffect(() => { const t = setTimeout(() => setFiltros((f) => ({ ...f, q: busqueda, pagina: 1 })), 300); return () => clearTimeout(t); }, [busqueda]);
  const lista = useCarga(() => api.votantes(eleccion.id, { ...filtros, tamano: 50 }), [api, eleccion.id, filtros, eleccion.estado]);
  const mesas = useCarga(() => api.mesas(eleccion.id), [api, eleccion.id]);
  const op = useOperacion({ alTerminar: () => lista.recargar() });
  const [form, setForm] = useState(VACIO);
  const [editando, setEditando] = useState(null);
  const [inhabilitando, setInhabilitando] = useState(null);
  const [justificacion, setJustificacion] = useState('');
  const [aviso, setAviso] = useState('');

  const presenciales = (mesas.datos?.mesas ?? []).filter((m) => !m.virtual);
  const datos = lista.datos;
  const paginas = datos ? Math.max(1, Math.ceil(datos.total / datos.tamano)) : 1;

  function guardar(e) {
    e.preventDefault();
    const cuerpo = { documento: form.documento, nombre: form.nombre, telefono: form.telefono || null };
    const accion = editando
      ? () => api.editarVotante(eleccion.id, editando, { ...cuerpo, mesaId: form.mesaId ? Number(form.mesaId) : null })
      : () => api.crearVotante(eleccion.id, { ...cuerpo, mesa: form.mesaId ? presenciales.find((m) => String(m.id) === String(form.mesaId))?.rutaTexto : '' });
    op.ejecutar('guardar', accion).then((r) => { if (r.ok) { setForm(VACIO); setEditando(null); } });
  }

  return (
    <div className="cuerpo">
      {!editable && !enCurso && <Aviso>{['BORRADOR', 'CONFIGURADA'].includes(eleccion.estado) ? 'Consulta del padrón en solo lectura.' : 'La elección ya se inició: el padrón está protegido. No se pueden incorporar ni retirar votantes.'}</Aviso>}
      {enCurso && <Aviso>Elección en curso: el padrón está protegido. La única excepción es inhabilitar, con justificación, a quien aún no ha votado.</Aviso>}
      {aviso && <Aviso tipo="exito">{aviso}</Aviso>}
      <ResultadoOperacion fallo={op.fallo} exito={op.exito} porDefecto="No se pudo completar la operación" />
      <MensajeError respuesta={lista.fallo} porDefecto="No se pudo cargar el padrón" />
      <section className="panel panel-tabla" aria-labelledby="titulo-padron">
          <div className="panel-cabecera">
            <h2 id="titulo-padron">Padrón {datos ? `(${datos.total.toLocaleString('es-CO')})` : ''}</h2>
            <div className="fila filtros-padron">
              <input type="search" aria-label="Buscar en el padrón" placeholder="Documento o nombre" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
              <select aria-label="Filtrar por mesa" value={filtros.mesa} onChange={(e) => setFiltros({ ...filtros, mesa: e.target.value, pagina: 1 })}>
                <option value="">Todas las mesas</option><option value="sin">Sin mesa asignada</option>
                {presenciales.map((m) => <option key={m.id} value={m.id}>{m.rutaTexto}</option>)}
              </select>
              <select aria-label="Filtrar por participación" value={filtros.participacion} onChange={(e) => setFiltros({ ...filtros, participacion: e.target.value, pagina: 1 })}>
                <option value="">Toda la participación</option><option value="voto">Ya votaron</option><option value="pendiente">No han votado</option>
              </select>
            </div>
          </div>
          <div className="tabla-scroll">
            <table>
              <thead><tr><th>Documento</th><th>Nombre</th><th>Teléfono</th><th>Mesa</th><th>Estado</th><th>Participación</th>{(editable || enCurso) && <th>Acciones</th>}</tr></thead>
              <tbody>
                {(datos?.votantes ?? []).map((v) => (
                  <tr key={v.id}>
                    <td className="mono">{v.documento}</td>
                    <th scope="row">{v.nombre}</th>
                    <td>{v.telefono || <span className="nota">—</span>}</td>
                    <td>{v.mesa || <span className="nota">Sin mesa</span>}</td>
                    <td><span className={v.habilitado ? 'estado estado-abierta' : 'estado estado-cerrada'}>{v.habilitado ? 'Habilitado' : 'Inhabilitado'}</span></td>
                    <td>{v.participacion.voto ? `Votó (${v.participacion.canal === 'VIRTUAL' ? 'virtual' : v.participacion.mesa}) · ${fechaHora(v.participacion.registradaEn)}` : 'No ha votado'}</td>
                    {(editable || enCurso) && (
                      <td><div className="fila">
                        {editable && <button type="button" className="boton boton-secundario boton-chico" onClick={() => { setEditando(v.id); setForm({ documento: v.documento, nombre: v.nombre, telefono: v.telefono || '', mesaId: v.mesaId || '' }); }}>Editar</button>}
                        {editable && <button type="button" className="boton boton-secundario boton-chico" onClick={() => op.ejecutar('habilitar', () => api.editarVotante(eleccion.id, v.id, { habilitado: !v.habilitado }))}>{v.habilitado ? 'Deshabilitar' : 'Habilitar'}</button>}
                        {editable && <button type="button" className="boton boton-secundario boton-chico" onClick={() => op.ejecutar('eliminar', () => api.eliminarVotante(eleccion.id, v.id))}>Retirar</button>}
                        {enCurso && v.habilitado && !v.participacion.voto && <button type="button" className="boton boton-secundario boton-chico" onClick={() => { setInhabilitando(v); setJustificacion(''); }}>Inhabilitar</button>}
                      </div></td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="panel-cabecera">
            <span className="nota">Página {filtros.pagina} de {paginas}</span>
            <div className="fila">
              <button type="button" className="boton boton-secundario boton-chico" disabled={filtros.pagina <= 1} onClick={() => setFiltros({ ...filtros, pagina: filtros.pagina - 1 })}>Anterior</button>
              <button type="button" className="boton boton-secundario boton-chico" disabled={filtros.pagina >= paginas} onClick={() => setFiltros({ ...filtros, pagina: filtros.pagina + 1 })}>Siguiente</button>
            </div>
          </div>
      </section>
        {(editable || inhabilitando) && (
          <div className="columnas">
            {inhabilitando && (
              <section className="panel confirmacion columna-lateral" aria-labelledby="titulo-inhabilitar">
                <h2 id="titulo-inhabilitar">Inhabilitar a {inhabilitando.nombre}</h2>
                <p className="nota">Excepción durante la elección: no podrá votar. Queda en la auditoría con tu justificación.</p>
                <label className="campo"><span>Justificación</span><textarea rows={2} maxLength={500} value={justificacion} onChange={(e) => setJustificacion(e.target.value)} /></label>
                <div className="fila">
                  <button type="button" className="boton boton-peligro" disabled={justificacion.trim().length < 10 || op.ocupada}
                    onClick={() => op.ejecutar('inhabilitar', () => api.inhabilitarVotante(eleccion.id, inhabilitando.id, justificacion)).then((r) => r.ok && setInhabilitando(null))}>Inhabilitar</button>
                  <button type="button" className="boton boton-secundario" onClick={() => setInhabilitando(null)}>Cancelar</button>
                </div>
              </section>
            )}
            {editable && (
              <section className="panel columna-lateral" aria-labelledby="titulo-form-votante">
                <h2 id="titulo-form-votante">{editando ? 'Editar votante' : 'Registrar votante'}</h2>
                <form className="campos" onSubmit={guardar}>
                  <label className="campo"><span>Documento</span><input value={form.documento} required maxLength={20} onChange={(e) => setForm({ ...form, documento: e.target.value })} /></label>
                  <label className="campo"><span>Nombre completo</span><input value={form.nombre} required minLength={3} maxLength={120} onChange={(e) => setForm({ ...form, nombre: e.target.value })} /></label>
                  <label className="campo"><span>Teléfono (formato internacional)</span><input value={form.telefono} placeholder="+573001234567" maxLength={20} onChange={(e) => setForm({ ...form, telefono: e.target.value })} /></label>
                  {presenciales.length > 0 && (
                    <label className="campo"><span>Mesa asignada</span>
                      <select value={form.mesaId} onChange={(e) => setForm({ ...form, mesaId: e.target.value })}>
                        <option value="">Sin mesa</option>
                        {presenciales.map((m) => <option key={m.id} value={m.id}>{m.rutaTexto}</option>)}
                      </select></label>
                  )}
                  <div className="fila">
                    <button type="submit" className="boton" disabled={op.ocupada}>{editando ? 'Guardar' : 'Registrar'}</button>
                    {editando && <button type="button" className="boton boton-secundario" onClick={() => { setEditando(null); setForm(VACIO); }}>Cancelar</button>}
                  </div>
                </form>
              </section>
            )}
            {editable && <div className="columna-principal"><Importacion eleccionId={eleccion.id} onTerminar={(t) => { setAviso(t); lista.recargar(); }} /></div>}
          </div>
        )}
    </div>
  );
}
