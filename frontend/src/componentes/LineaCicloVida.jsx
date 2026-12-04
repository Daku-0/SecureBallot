import { estadoLegible, listaConO } from '../contexto.js';

/**
 * Ciclo de vida de la elección (el grafo lo impone el servidor y la base:
 * tabla transiciones). Solo dibuja dónde está la elección.
 */
export const CAMINO = Object.freeze(['BORRADOR', 'CONFIGURADA', 'EN_CURSO', 'CERRADA', 'EN_ESCRUTINIO', 'PUBLICADA', 'ARCHIVADA']);
export const RAMA_CANCELACION = Object.freeze({ estado: 'CANCELADA', desde: Object.freeze(['BORRADOR', 'CONFIGURADA', 'EN_CURSO', 'CERRADA']) });

export default function LineaCicloVida({ fase }) {
  if (!fase) return null;
  const cancelada = fase === 'CANCELADA';
  const indice = CAMINO.indexOf(fase);
  const clase = (estado, i) => (estado === fase ? 'paso paso-actual' : !cancelada && indice >= 0 && i < indice ? 'paso paso-hecho' : 'paso');
  return (
    <figure className="linea-ciclo">
      <figcaption className="nota">Ciclo de vida de la elección</figcaption>
      <ol className="linea-camino" aria-label="Ciclo de vida de la elección">
        {CAMINO.map((estado, i) => (
          <li key={estado} className={clase(estado, i)} aria-current={estado === fase ? 'step' : undefined}>
            <span className="paso-marca" aria-hidden="true" />
            <span className="paso-nombre">{estadoLegible(estado)}</span>
            {!cancelada && indice >= 0 && i < indice && <span className="sr-only"> (completado)</span>}
          </li>
        ))}
      </ol>
      <p className={cancelada ? 'linea-rama linea-rama-activa' : 'linea-rama'}>
        <span className={cancelada ? 'paso paso-actual' : 'paso'} aria-current={cancelada ? 'step' : undefined}>
          <span className="paso-marca" aria-hidden="true" />
          <span className="paso-nombre">Cancelada</span>
        </span>
        {' '}— desde {listaConO(RAMA_CANCELACION.desde.map(estadoLegible).map((t) => t.toLowerCase()))}, con justificación; después solo cabe archivarla.
      </p>
    </figure>
  );
}
