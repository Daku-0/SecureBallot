import { useState } from 'react';
import { useApi } from '../../estado/sesion.jsx';
import { useEleccion } from '../../estado/eleccion.jsx';
import { useCarga } from '../../estado/useCarga.js';
import { useOperacion } from '../../estado/useOperacion.js';
import { etiquetaDeRol, fechaHora } from '../../contexto.js';
import Aviso from '../../componentes/Aviso.jsx';
import MensajeError from '../../componentes/MensajeError.jsx';
import ResultadoOperacion from '../../componentes/ResultadoOperacion.jsx';

/**
 * Personal de ESTA elección: administradores electorales, auditores y jurados por mesa.
 * Antes de iniciar se asigna y quita libremente; después es una excepción con
 * justificación obligatoria y queda en el historial.
 */
export default function Personal() {
  const api = useApi();
  const { eleccion, puede } = useEleccion();
  const [historial, setHistorial] = useState(false);
  const lista = useCarga(() => api.personal(eleccion.id, historial), [api, eleccion.id, historial, eleccion.estado]);
  const gestiona = puede('gestionarPersonal');
  const operadores = useCarga(() => (gestiona ? api.operadoresDisponibles(eleccion.id) : Promise.resolve({ ok: true, datos: { operadores: [] } })), [api, eleccion.id, gestiona]);
  const mesas = useCarga(() => api.mesas(eleccion.id), [api, eleccion.id]);
  const op = useOperacion({ alTerminar: () => lista.recargar() });
  const excepcion = !['BORRADOR', 'CONFIGURADA'].includes(eleccion.estado);
  const [form, setForm] = useState({ operadorId: '', rol: 'JURADO', mesaId: '', justificacion: '' });
  const [retirando, setRetirando] = useState(null);
  const [justificacion, setJustificacion] = useState('');

  const presenciales = (mesas.datos?.mesas ?? []).filter((m) => !m.virtual && !m.cerrada);
  function asignar(e) {
    e.preventDefault();
    op.ejecutar('asignar', () => api.asignar(eleccion.id, {
      operadorId: Number(form.operadorId), rol: form.rol, mesaId: form.rol === 'JURADO' ? Number(form.mesaId) : undefined,
      justificacion: excepcion ? form.justificacion : undefined,
    })).then((r) => r.ok && setForm({ ...form, justificacion: '' }));
  }
  function retirar(a) {
    if (!excepcion) { op.ejecutar(`retirar:${a.id}`, () => api.retirarAsignacion(eleccion.id, a.id)); return; }
    setRetirando(a); setJustificacion('');
  }
  const confirmarRetiro = () => op.ejecutar('retirar', () => api.retirarAsignacion(eleccion.id, retirando.id, justificacion)).then((r) => r.ok && setRetirando(null));

  const asignaciones = lista.datos?.asignaciones ?? [];
  return (
    <div className="cuerpo">
      {excepcion && gestiona && <Aviso>La elección ya se inició: asignar o retirar personal es una excepción que exige justificación y queda en el historial y la auditoría.</Aviso>}
      <MensajeError respuesta={lista.fallo} porDefecto="No se pudo cargar el personal" />
      <ResultadoOperacion fallo={op.fallo} exito={op.exito} porDefecto="No se pudo completar la operación" />
      <div className="columnas">
        <section className="panel panel-tabla columna-principal" aria-labelledby="titulo-personal">
          <div className="panel-cabecera">
            <h2 id="titulo-personal">{historial ? 'Historial de asignaciones' : 'Asignaciones vigentes'}</h2>
            <label className="radio"><input type="checkbox" checked={historial} onChange={(e) => setHistorial(e.target.checked)} /> Incluir retiradas</label>
          </div>
          <div className="tabla-scroll">
            <table>
              <thead><tr><th>Persona</th><th>Rol</th><th>Mesa</th><th>Desde</th>{historial && <th>Hasta</th>}<th>Asignó</th>{historial && <th>Motivo</th>}{gestiona && <th>Acción</th>}</tr></thead>
              <tbody>
                {asignaciones.map((a) => (
                  <tr key={a.id}>
                    <th scope="row">{a.nombre} <small className="nota"><code>{a.usuario}</code></small></th>
                    <td>{etiquetaDeRol(a.rol)}</td>
                    <td>{a.mesa ?? '—'}</td>
                    <td>{fechaHora(a.desde)}</td>
                    {historial && <td>{a.hasta ? `${fechaHora(a.hasta)} (${a.retiradaPor})` : 'Vigente'}</td>}
                    <td>{a.asignadaPor}</td>
                    {historial && <td>{a.motivo ?? '—'}</td>}
                    {gestiona && <td>{a.vigente && <button type="button" className="boton boton-secundario boton-chico" disabled={op.ocupada} onClick={() => retirar(a)}>Retirar</button>}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {asignaciones.length === 0 && <p className="nota" style={{ padding: '0 24px 20px' }}>No hay asignaciones.</p>}
        </section>
        {gestiona && (
          <aside className="columna-lateral">
            {retirando && (
              <section className="panel confirmacion" aria-labelledby="titulo-retiro">
                <h2 id="titulo-retiro">Retirar a {retirando.nombre}</h2>
                <label className="campo"><span>Justificación (queda en el historial y la auditoría)</span>
                  <textarea rows={2} maxLength={500} value={justificacion} onChange={(e) => setJustificacion(e.target.value)} /></label>
                <div className="fila">
                  <button type="button" className="boton boton-peligro" disabled={op.ocupada || justificacion.trim().length < 10} onClick={confirmarRetiro}>Retirar</button>
                  <button type="button" className="boton boton-secundario" onClick={() => setRetirando(null)}>Cancelar</button>
                </div>
              </section>
            )}
            <section className="panel" aria-labelledby="titulo-asignar">
              <h2 id="titulo-asignar">Asignar responsabilidad</h2>
              <form className="campos" onSubmit={asignar}>
                <label className="campo"><span>Persona</span>
                  <select value={form.operadorId} required onChange={(e) => setForm({ ...form, operadorId: e.target.value })}>
                    <option value="">Selecciona un operador…</option>
                    {(operadores.datos?.operadores ?? []).map((o) => <option key={o.id} value={o.id}>{o.nombre} ({o.usuario})</option>)}
                  </select></label>
                <label className="campo"><span>Rol en esta elección</span>
                  <select value={form.rol} onChange={(e) => setForm({ ...form, rol: e.target.value })}>
                    <option value="JURADO">Jurado de mesa</option><option value="AUDITOR">Auditor</option><option value="ADMIN_ELECTORAL">Administrador electoral</option>
                  </select></label>
                {form.rol === 'JURADO' && (
                  <label className="campo"><span>Mesa</span>
                    <select value={form.mesaId} required onChange={(e) => setForm({ ...form, mesaId: e.target.value })}>
                      <option value="">Selecciona una mesa…</option>
                      {presenciales.map((m) => <option key={m.id} value={m.id}>{m.rutaTexto}{m.jurados ? ` (${m.jurados} jurado/s)` : ''}</option>)}
                    </select></label>
                )}
                {excepcion && <label className="campo"><span>Justificación</span><textarea rows={2} maxLength={500} required value={form.justificacion} onChange={(e) => setForm({ ...form, justificacion: e.target.value })} /></label>}
                <small>Un auditor no puede ser jurado ni administrador en la misma elección.</small>
                <button type="submit" className="boton" disabled={op.ocupada}>Asignar</button>
              </form>
              <p className="nota">Las cuentas de operadores las crea el administrador de la plataforma en «Operadores».</p>
            </section>
          </aside>
        )}
      </div>
    </div>
  );
}
