import Icono from './Iconos.jsx';

/**
 * Indicador de una cifra o un estado (va dentro de un <dl className="kpis">).
 * Solo presenta datos que ya entregó el servidor; `tono` no transmite
 * información por sí solo: el texto siempre la dice.
 */
export default function Kpi({ etiqueta, valor, icono, tono = 'info', sub, claseValor }) {
  if (!icono) {
    return (
      <div className="kpi kpi-simple">
        <dt>{etiqueta}</dt>
        <dd className={claseValor}>{valor}</dd>
        {sub && <span className="kpi-sub">{sub}</span>}
      </div>
    );
  }
  return (
    <div className={`kpi tono-${tono}`}>
      <span className="kpi-icono" aria-hidden="true"><Icono nombre={icono} /></span>
      <dt>{etiqueta}</dt>
      <dd className={claseValor}>{valor}</dd>
    </div>
  );
}
