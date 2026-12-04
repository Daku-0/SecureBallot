import { useId } from 'react';
import { useConfirmacion, AvisoRetirada } from './ConfirmarConJustificacion.jsx';

/**
 * Operación irreversible sin justificación (abrir la elección): paso previo que
 * explica su efecto. Solo se ofrece si el servidor la declara en accionesPermitidas.
 */
export default function ConfirmarAccion({
  operacion, etiqueta, explicacion, confirmar = 'Sí, continuar', enCursoTexto, ocupada = false, enCurso = false, onConfirmar,
}) {
  const { disponible, abierta, setAbierta, retirada, setRetirada, enviar } = useConfirmacion(operacion);
  const id = useId();

  if (retirada) return <AvisoRetirada onCerrar={() => setRetirada(false)} />;
  if (!disponible) return null;
  if (!abierta) {
    return <button type="button" className="boton" disabled={ocupada} onClick={() => setAbierta(true)}>{etiqueta}</button>;
  }
  return (
    <div className="confirmacion" role="group" aria-label={`Confirmar: ${etiqueta}`} aria-describedby={`${id}-exp`}>
      <p id={`${id}-exp`}>{explicacion}</p>
      <div className="fila">
        <button type="button" className="boton" onClick={() => enviar(onConfirmar)} disabled={ocupada}>{enCurso && enCursoTexto ? enCursoTexto : confirmar}</button>
        <button type="button" className="boton boton-secundario" disabled={enCurso} onClick={() => setAbierta(false)}>Volver</button>
      </div>
    </div>
  );
}
