import { useState } from 'react';
import { useApi } from '../../estado/sesion.jsx';
import { useEleccion } from '../../estado/eleccion.jsx';
import { useCarga } from '../../estado/useCarga.js';
import { useOperacion } from '../../estado/useOperacion.js';
import Aviso from '../../componentes/Aviso.jsx';
import MensajeError from '../../componentes/MensajeError.jsx';
import ResultadoOperacion from '../../componentes/ResultadoOperacion.jsx';

const VACIO = { nombre: '', lista: '', descripcion: '' };

/** Candidatos, listas u opciones del tarjetón. Bloqueados desde que se inicia la elección. */
export default function Candidatos() {
  const api = useApi();
  const { eleccion, puede } = useEleccion();
  const lista = useCarga(() => api.candidatos(eleccion.id), [api, eleccion.id, eleccion.estado]);
  const op = useOperacion({ alTerminar: () => lista.recargar() });
  const editable = puede('editarCandidatos');
  const [form, setForm] = useState(VACIO);
  const [editando, setEditando] = useState(null);

  const candidatos = lista.datos?.candidatos ?? [];
  const activos = candidatos.filter((c) => c.estado === 'ACTIVA');

  function guardar(e) {
    e.preventDefault();
    const accion = editando ? () => api.editarCandidato(eleccion.id, editando, form) : () => api.crearCandidato(eleccion.id, form);
    op.ejecutar('guardar', accion).then((r) => { if (r.ok) { setForm(VACIO); setEditando(null); } });
  }
  function mover(i, delta) {
    const ids = activos.map((c) => c.id);
    const j = i + delta;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    op.ejecutar('orden', () => api.ordenarCandidatos(eleccion.id, ids));
  }

  return (
    <div className="cuerpo">
      {!editable && <Aviso>{['BORRADOR', 'CONFIGURADA'].includes(eleccion.estado) ? 'Solo el administrador electoral modifica los candidatos.' : 'La elección ya se inició: los candidatos y el tarjetón están protegidos contra cambios.'}</Aviso>}
      <MensajeError respuesta={lista.fallo} porDefecto="No se pudieron cargar los candidatos" />
      <ResultadoOperacion fallo={op.fallo} exito={op.exito} porDefecto="No se pudo completar la operación" />
      <div className="columnas">
        <section className="panel panel-tabla columna-principal" aria-labelledby="titulo-tarjeton">
          <div className="panel-cabecera">
            <h2 id="titulo-tarjeton">Tarjetón ({activos.length} opciones{eleccion.reglas.votoEnBlanco ? ' + voto en blanco' : ''})</h2>
          </div>
          <div className="tabla-scroll">
            <table>
              <thead><tr><th>Pos.</th><th>Nombre</th><th>Lista o partido</th><th>Texto del tarjetón</th><th>Estado</th>{editable && <th>Acciones</th>}</tr></thead>
              <tbody>
                {candidatos.map((c) => {
                  const i = activos.indexOf(c);
                  return (
                    <tr key={c.id}>
                      <td>{c.estado === 'ACTIVA' ? i + 1 : '—'}</td>
                      <th scope="row">{c.nombre}</th>
                      <td>{c.lista || '—'}</td>
                      <td>{c.descripcion || '—'}</td>
                      <td><span className={c.estado === 'ACTIVA' ? 'estado estado-abierta' : 'estado estado-cerrada'}>{c.estado === 'ACTIVA' ? 'Activa' : 'Retirada'}</span></td>
                      {editable && (
                        <td><div className="fila">
                          {c.estado === 'ACTIVA' && i > 0 && <button type="button" className="boton boton-secundario boton-chico" aria-label={`Subir ${c.nombre}`} onClick={() => mover(i, -1)}>↑</button>}
                          {c.estado === 'ACTIVA' && i < activos.length - 1 && <button type="button" className="boton boton-secundario boton-chico" aria-label={`Bajar ${c.nombre}`} onClick={() => mover(i, 1)}>↓</button>}
                          <button type="button" className="boton boton-secundario boton-chico" onClick={() => { setEditando(c.id); setForm({ nombre: c.nombre, lista: c.lista, descripcion: c.descripcion }); }}>Editar</button>
                          <button type="button" className="boton boton-secundario boton-chico" onClick={() => op.ejecutar('estado', () => api.estadoCandidato(eleccion.id, c.id, c.estado === 'ACTIVA' ? 'RETIRADA' : 'ACTIVA'))}>
                            {c.estado === 'ACTIVA' ? 'Retirar' : 'Reactivar'}
                          </button>
                        </div></td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {candidatos.length === 0 && <p className="nota" style={{ padding: '0 24px 20px' }}>Aún no hay candidatos.</p>}
        </section>
        {editable && (
          <aside className="panel columna-lateral" aria-labelledby="titulo-form-candidato">
            <h2 id="titulo-form-candidato">{editando ? 'Editar candidato' : 'Registrar candidato'}</h2>
            <form className="campos" onSubmit={guardar}>
              <label className="campo"><span>Nombre (candidato, lista u opción)</span><input value={form.nombre} required minLength={2} maxLength={100} onChange={(e) => setForm({ ...form, nombre: e.target.value })} /></label>
              <label className="campo"><span>Lista, partido o plancha</span><input value={form.lista} maxLength={100} onChange={(e) => setForm({ ...form, lista: e.target.value })} /></label>
              <label className="campo"><span>Texto que aparece en el tarjetón</span><textarea rows={3} maxLength={300} value={form.descripcion} onChange={(e) => setForm({ ...form, descripcion: e.target.value })} /></label>
              <div className="fila">
                <button type="submit" className="boton" disabled={op.ocupada}>{editando ? 'Guardar cambios' : 'Registrar'}</button>
                {editando && <button type="button" className="boton boton-secundario" onClick={() => { setEditando(null); setForm(VACIO); }}>Cancelar</button>}
              </div>
            </form>
          </aside>
        )}
      </div>
    </div>
  );
}
