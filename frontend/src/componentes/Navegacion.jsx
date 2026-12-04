import { NavLink } from 'react-router-dom';
import { useSesion } from '../estado/sesion.jsx';
import { RUTAS_PUBLICAS, RUTAS_OPERADOR } from '../rutas.js';
import Icono from './marco/Iconos.jsx';

function Enlace({ r, end = false }) {
  return (
    <li>
      <NavLink to={r.ruta} end={end} className="enlace-seccion">
        <Icono nombre={r.icono} />
        <span>{r.etiqueta}</span>
      </NavLink>
    </li>
  );
}

/**
 * Secciones que se ofrecen (enlaces reales: atrás/adelante y enlaces directos).
 * 'lateral': entorno de operadores; 'superior': entorno público.
 */
export default function Navegacion({ variante = 'superior' }) {
  const { sesion } = useSesion();
  if (variante === 'superior') {
    return (
      <nav className="navegacion navegacion-superior" aria-label="Secciones">
        <ul>{RUTAS_PUBLICAS.map((r) => <Enlace key={r.ruta} r={r} />)}</ul>
      </nav>
    );
  }
  const propias = RUTAS_OPERADOR.filter((r) => !r.soloAdminPlataforma || sesion.adminPlataforma);
  return (
    <nav className="navegacion navegacion-lateral" aria-label="Secciones">
      <ul>
        {propias.map((r) => <Enlace key={r.ruta} r={r} />)}
        <li aria-hidden="true"><span className="navegacion-grupo">Votación y consulta pública</span></li>
        {RUTAS_PUBLICAS.map((r) => <Enlace key={r.ruta} r={r} />)}
      </ul>
    </nav>
  );
}
