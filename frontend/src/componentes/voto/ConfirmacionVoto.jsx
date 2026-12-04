import { useEffect, useRef } from 'react';

/**
 * Revisión antes de depositar: única pantalla que muestra la opción elegida.
 * Recibe el foco al aparecer.
 */
export default function ConfirmacionVoto({ seleccion, destino, enviando, onDepositar, onVolver }) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <div ref={ref} tabIndex={-1} className="confirmacion" role="group" aria-label="Confirmar voto">
      <span className="chip chip-atencion" style={{ alignSelf: 'flex-start' }}>Paso irreversible</span>
      <p>
        Vas a depositar el voto por <strong>{seleccion}</strong>{' '}
        en <strong>{destino}</strong>. Esta acción no se puede deshacer.
      </p>
      <div className="fila">
        <button type="button" className="boton boton-grande" onClick={onDepositar} disabled={enviando}>{enviando ? 'Depositando…' : 'Depositar voto'}</button>
        <button type="button" className="boton boton-secundario" onClick={onVolver} disabled={enviando}>Volver</button>
      </div>
    </div>
  );
}
