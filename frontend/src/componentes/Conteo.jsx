import Rayitas from './Rayitas.jsx';
import { nombreVisible } from '../contexto.js';

const MAX_RAYITAS = 60; // por encima de esto el conteo en rayitas deja de ser legible y basta la barra

/**
 * Distribución de los votos válidos por opción: barra proporcional (decorativa,
 * las cifras van en texto) y, debajo, el conteo en rayitas a la manera de las
 * actas de escrutinio. Un solo tono para todas las opciones: el color no
 * identifica partidos. El voto en blanco va en gris.
 */
export default function Conteo({ votosPorCandidato, ganador }) {
  const filas = Object.entries(votosPorCandidato).sort(([, a], [, b]) => b - a);
  const total = filas.reduce((suma, [, v]) => suma + v, 0);
  return (
    <ol className="conteo">
      {filas.map(([clave, votos]) => {
        const pct = total === 0 ? 0 : (votos * 100) / total;
        const clases = ['fila-conteo', clave === ganador && 'ganador', clave === 'VOTO_BLANCO' && 'blanco'].filter(Boolean).join(' ');
        return (
          <li key={clave} className={clases}>
            <div className="fila-cabecera">
              <span className="fila-nombre">{nombreVisible(clave)}</span>
              {clave === ganador && <span className="etiqueta-ganador">Más votado</span>}
              <span className="fila-cifra">{votos.toLocaleString('es-CO')}</span>
              <span className="fila-pct">{pct.toLocaleString('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %</span>
            </div>
            <div className="barra" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
            {votos <= MAX_RAYITAS && <Rayitas votos={votos} />}
          </li>
        );
      })}
    </ol>
  );
}
