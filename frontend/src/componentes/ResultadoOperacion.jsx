import { useEffect, useRef } from 'react';
import Aviso from './Aviso.jsx';
import MensajeError from './MensajeError.jsx';

/**
 * Resultado de la última operación (éxito o error). Al aparecer recibe el foco,
 * para que el teclado y los lectores de pantalla lleguen a él.
 */
export default function ResultadoOperacion({ fallo, exito, porDefecto }) {
  const ref = useRef(null);
  useEffect(() => { if ((fallo || exito) && ref.current) ref.current.focus(); }, [fallo, exito]);
  if (!fallo && !exito) return null;
  return (
    <div ref={ref} tabIndex={-1} className="resultado-operacion">
      {fallo ? <MensajeError respuesta={fallo} porDefecto={porDefecto} /> : <Aviso tipo="exito">{exito}</Aviso>}
    </div>
  );
}
