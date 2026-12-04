/**
 * Indicador de integridad de la cadena de huellas de la auditoría
 * (LoggerCentralizado.verificarIntegridad(), Singleton de la semana 3).
 * Una cadena íntegra NO significa que toda la elección esté correcta: solo que
 * ninguna entrada ya registrada fue alterada o eliminada.
 */
export default function IndicadoresVerificacion({ integra, total, mostradas }) {
  return (
    <div className="indicadores-verificacion">
      <section className={integra ? 'integridad integridad-ok' : 'integridad integridad-mal'} aria-labelledby="ind-cadena" role="status">
        <h2 id="ind-cadena" className="indicador-titulo">Cadena de huellas de la auditoría</h2>
        <strong>{integra ? 'Cadena íntegra' : 'Cadena alterada'}</strong>
        <span>{total} entradas verificadas · se muestran las {mostradas} más recientes</span>
        <p className="nota">Solo indica si alguna entrada ya registrada fue alterada o eliminada. No dice nada sobre si el conteo es correcto.</p>
      </section>
    </div>
  );
}
