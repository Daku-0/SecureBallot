import Conteo from '../Conteo.jsx';
import Kpi from '../marco/Kpi.jsx';

/** Resumen, distribución y desglose por unidad de un resultado (operadores y público). */
export default function TablasResultados({ r }) {
  const pct = r.habilitados ? ((r.participacion * 100) / r.habilitados).toFixed(1) : null;
  return (
    <>
      <dl className="kpis" aria-label="Resumen de resultados">
        <Kpi etiqueta="Votos escrutados" valor={r.totalVotos.toLocaleString('es-CO')} icono="votar" tono="exito" />
        <Kpi etiqueta="Participación" valor={pct !== null ? `${r.participacion.toLocaleString('es-CO')} de ${r.habilitados.toLocaleString('es-CO')} (${pct} %)` : '—'} icono="jurados" />
        <Kpi etiqueta="Mesas" valor={String(r.totalMesas)} icono="mesa" />
        <Kpi etiqueta="Resultado" valor={r.ganador === 'EMPATE' ? 'Empate' : r.ganadorNombre ?? 'Sin votos'} icono="resultados" />
      </dl>
      <section className="panel" aria-labelledby="titulo-distribucion">
        <div className="panel-cabecera"><h2 id="titulo-distribucion">Distribución de votos</h2><span className="nota">Porcentajes sobre los votos escrutados</span></div>
        {r.totalVotos > 0 ? <Conteo votosPorCandidato={r.votosPorCandidato} ganador={r.ganadorNombre} /> : <p className="nota">No se registraron votos.</p>}
      </section>
      {r.porUnidad.length > 0 && (
        <section className="panel panel-tabla" aria-labelledby="titulo-por-unidad">
          <div className="panel-cabecera"><h2 id="titulo-por-unidad">Resultados por unidad</h2><span className="nota">Consolidado del árbol de la elección (Composite)</span></div>
          <div className="tabla-scroll">
            <table>
              <thead><tr><th>Unidad</th><th>Nivel</th><th className="num">Mesas</th><th className="num">Votos</th><th>Más votado</th></tr></thead>
              <tbody>{r.porUnidad.map((u, i) => (
                <tr key={`${u.nombre}-${i}`}><th scope="row">{u.nombre}</th><td>{u.nivel}</td><td className="num">{u.mesas}</td><td className="num">{u.votos}</td><td>{u.resultados[0] ? `${u.resultados[0].nombre} (${u.resultados[0].votos})` : '—'}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
