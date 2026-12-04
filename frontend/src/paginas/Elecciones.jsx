import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApi, useSesion } from '../estado/sesion.jsx';
import { useCarga } from '../estado/useCarga.js';
import { describirError } from '../api/errores.js';
import { TIPOS_ELECCION, MODALIDADES, TONO_ESTADO, estadoLegible, etiquetaDe, etiquetaDeRol, fechaHora } from '../contexto.js';
import Aviso from '../componentes/Aviso.jsx';
import MensajeError from '../componentes/MensajeError.jsx';
import EncabezadoPagina from '../componentes/marco/EncabezadoPagina.jsx';
import Icono from '../componentes/marco/Iconos.jsx';

/** Elecciones que la persona puede gestionar (todas, para el administrador de la plataforma) y creación de nuevas. */
export default function Elecciones() {
  const api = useApi();
  const { sesion } = useSesion();
  const navegar = useNavigate();
  const lista = useCarga(() => api.elecciones(), [api]);
  const [creando, setCreando] = useState(false);
  const [datos, setDatos] = useState({ nombre: '', descripcion: '', tipo: 'ESTUDIANTIL', modalidad: 'MIXTA' });
  const [error, setError] = useState('');

  async function crear(e) {
    e.preventDefault();
    setError('');
    const r = await api.crearEleccion(datos);
    if (!r.ok) { setError(describirError(r, 'No se pudo crear la elección').mensaje); return; }
    navegar(`/elecciones/${r.datos.id}/configuracion`);
  }

  const elecciones = lista.datos?.elecciones ?? [];
  return (
    <section className="pagina" aria-labelledby="titulo-elecciones">
      <EncabezadoPagina id="titulo-elecciones" titulo="Elecciones"
        descripcion={sesion.adminPlataforma ? 'Todas las elecciones de la plataforma. Cada una tiene su configuración, padrón, personal, resultados y auditoría.' : 'Las elecciones en las que tienes una asignación vigente.'}>
        {sesion.adminPlataforma && !creando && <button type="button" className="boton" onClick={() => setCreando(true)}>Nueva elección</button>}
      </EncabezadoPagina>
      <div className="cuerpo">
        {creando && (
          <section className="panel" aria-labelledby="titulo-nueva-eleccion">
            <h2 id="titulo-nueva-eleccion">Nueva elección</h2>
            <p className="nota">Se crea en borrador. Después configuras fechas, reglas, estructura, candidatos, padrón y personal.</p>
            <form className="campos" onSubmit={crear}>
              <div className="fila fila-formulario">
                <label className="campo"><span>Nombre</span>
                  <input value={datos.nombre} required minLength={3} maxLength={120} onChange={(e) => setDatos({ ...datos, nombre: e.target.value })} /></label>
                <label className="campo"><span>Tipo</span>
                  <select value={datos.tipo} onChange={(e) => setDatos({ ...datos, tipo: e.target.value })}>{TIPOS_ELECCION.map((t) => <option key={t.valor} value={t.valor}>{t.etiqueta}</option>)}</select></label>
                <label className="campo"><span>Modalidad</span>
                  <select value={datos.modalidad} onChange={(e) => setDatos({ ...datos, modalidad: e.target.value })}>{MODALIDADES.map((t) => <option key={t.valor} value={t.valor}>{t.etiqueta}</option>)}</select></label>
              </div>
              <label className="campo"><span>Descripción</span>
                <textarea rows={2} maxLength={2000} value={datos.descripcion} onChange={(e) => setDatos({ ...datos, descripcion: e.target.value })} /></label>
              {error && <Aviso tipo="error">{error}</Aviso>}
              <div className="fila">
                <button type="submit" className="boton">Crear en borrador</button>
                <button type="button" className="boton boton-secundario" onClick={() => setCreando(false)}>Cancelar</button>
              </div>
            </form>
          </section>
        )}
        <MensajeError respuesta={lista.fallo} porDefecto="No se pudieron cargar las elecciones" />
        {!lista.cargando && elecciones.length === 0 && (
          <div className="panel vacio">
            <span className="vacio-icono"><Icono nombre="eleccion" /></span>
            <h2>{sesion.adminPlataforma ? 'Aún no hay elecciones' : 'No tienes asignaciones vigentes'}</h2>
            <p className="nota">{sesion.adminPlataforma ? 'Crea la primera con «Nueva elección».' : 'El administrador de una elección debe asignarte un rol en ella.'}</p>
          </div>
        )}
        {elecciones.length > 0 && (
          <section className="panel panel-tabla" aria-labelledby="titulo-lista-elecciones">
            <div className="panel-cabecera"><h2 id="titulo-lista-elecciones">{elecciones.length} elección(es)</h2></div>
            <div className="tabla-scroll">
              <table>
                <thead><tr><th>Elección</th><th>Tipo</th><th>Modalidad</th><th>Estado</th><th>Apertura</th><th>Mis roles</th></tr></thead>
                <tbody>
                  {elecciones.map((e) => (
                    <tr key={e.id}>
                      <th scope="row"><Link to={`/elecciones/${e.id}`}>{e.nombre}</Link></th>
                      <td>{etiquetaDe(TIPOS_ELECCION, e.tipo)}</td>
                      <td>{etiquetaDe(MODALIDADES, e.modalidad)}</td>
                      <td><span className={`chip chip-${TONO_ESTADO[e.estado]}`}><span className="chip-punto" aria-hidden="true" />{estadoLegible(e.estado)}</span></td>
                      <td>{fechaHora(e.fechaApertura)}</td>
                      <td>{e.misRoles.map(etiquetaDeRol).join(', ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </section>
  );
}
