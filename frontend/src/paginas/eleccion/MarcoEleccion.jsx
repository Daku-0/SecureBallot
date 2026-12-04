import { NavLink, Outlet } from 'react-router-dom';
import { useEleccion } from '../../estado/eleccion.jsx';
import { SECCIONES_ELECCION } from '../../rutas.js';
import { TONO_ESTADO, estadoLegible, etiquetaDeRol } from '../../contexto.js';
import Aviso from '../../componentes/Aviso.jsx';

/** Marco de una elección: nombre, estado, roles de la persona y secciones disponibles. */
export default function MarcoEleccion() {
  const contexto = useEleccion();
  const { eleccion, error, cargando, id } = contexto;
  if (cargando && !eleccion) return <div className="cuerpo" style={{ paddingTop: 32 }}><p className="nota" role="status">Cargando la elección…</p></div>;
  if (!eleccion) return <div className="cuerpo" style={{ paddingTop: 32 }}><Aviso tipo="error">{error || 'No se pudo cargar la elección'}</Aviso></div>;
  const secciones = SECCIONES_ELECCION.filter((s) => s.visible(contexto));
  return (
    <div className="pagina">
      <header className="encabezado-pagina encabezado-eleccion">
        <div>
          <span className="etiqueta-seccion">Elección</span>
          <h1 id="titulo-eleccion">{eleccion.nombre}</h1>
          <p className="lead">Tus roles en esta elección: {eleccion.misRoles.map(etiquetaDeRol).join(', ') || '—'}</p>
        </div>
        <span className={`chip chip-${TONO_ESTADO[eleccion.estado]}`}><span className="chip-punto" aria-hidden="true" />{estadoLegible(eleccion.estado)}</span>
      </header>
      <nav className="pestanas" aria-label="Secciones de la elección">
        <ul>
          {secciones.map((s) => (
            <li key={s.sub}><NavLink end={s.sub === ''} to={`/elecciones/${id}${s.sub ? `/${s.sub}` : ''}`}>{s.etiqueta}</NavLink></li>
          ))}
        </ul>
      </nav>
      <Outlet />
    </div>
  );
}
