export const PASOS = Object.freeze(['Identificación', 'Tarjetón', 'Revisión', 'Comprobante']);

/** Indicador del paso actual del voto (solo presentación). */
export default function PasosVoto({ paso }) {
  return (
    <ol className="pasos-voto" aria-label="Pasos del voto">
      {PASOS.map((nombre, i) => (
        <li key={nombre} className={i + 1 === paso ? 'paso-voto paso-voto-actual' : i + 1 < paso ? 'paso-voto paso-voto-hecho' : 'paso-voto'}
          aria-current={i + 1 === paso ? 'step' : undefined}>
          <span className="sr-only">Paso {i + 1} de {PASOS.length}: </span>{nombre}
        </li>
      ))}
    </ol>
  );
}
