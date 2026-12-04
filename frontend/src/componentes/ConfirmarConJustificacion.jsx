import { useEffect, useId, useRef, useState } from 'react';
import { useEleccion } from '../estado/eleccion.jsx';

// Ayuda visual con los límites que publica el servidor (/api/estado → reglas.justificacion).
// Quien decide es el servidor: si la rechaza, se muestra su mensaje y el texto se conserva.
export const justificacionValida = (texto, { minimo = 10, maximo = 300 } = {}) => {
  const t = texto.trim();
  return t.length >= minimo && t.length <= maximo && !/\d{6,}/.test(t);
};

/**
 * Seguimiento de una confirmación abierta frente a cambios del estado:
 * si la operación deja de estar en accionesPermitidas mientras se confirma
 * (p. ej., otro administrador ya la hizo), se avisa en lugar de dejarla abierta.
 * Mientras se envía no cuenta: la propia operación hace que desaparezca.
 */
export function useConfirmacion(operacion) {
  const { puede } = useEleccion();
  const disponible = !operacion || puede(operacion);
  const [abierta, setAbierta] = useState(false);
  const [retirada, setRetirada] = useState(false);
  const [intentos, setIntentos] = useState(0);
  const enviando = useRef(false);
  useEffect(() => {
    if (abierta && !disponible && !enviando.current) { setAbierta(false); setRetirada(true); }
  }, [abierta, disponible, intentos]);

  /** Envía; si sale bien, cierra. Si falla, queda abierta (con lo escrito) salvo que la acción ya no exista. */
  async function enviar(fn) {
    enviando.current = true;
    let r;
    try { r = await fn(); } finally { enviando.current = false; }
    if (r?.ok) setAbierta(false); else setIntentos((n) => n + 1); // vuelve a mirar el estado ya recargado
    return r;
  }
  return { disponible, abierta, setAbierta, retirada, setRetirada, enviar };
}

export function AvisoRetirada({ onCerrar }) {
  return (
    <div className="aviso aviso-info" role="status">
      La elección cambió mientras confirmabas y esta acción ya no está disponible.{' '}
      <button type="button" className="boton boton-secundario boton-chico" onClick={onCerrar}>Entendido</button>
    </div>
  );
}

/**
 * Operación irreversible que exige confirmación y una justificación que queda
 * en la auditoría (cancelar, archivar, reiniciar).
 * Con `operacion`, solo se ofrece si el servidor la declara en accionesPermitidas.
 */
export default function ConfirmarConJustificacion({
  operacion, etiqueta, confirmar = 'Sí, continuar', enCursoTexto, explicacion, reglas, ocupada = false, enCurso = false, onConfirmar,
}) {
  const { disponible, abierta, setAbierta, retirada, setRetirada, enviar } = useConfirmacion(operacion);
  const [justificacion, setJustificacion] = useState('');
  const id = useId();
  const minimo = reglas?.minimo ?? 10;
  const maximo = reglas?.maximo ?? 300;

  async function confirmarAhora() {
    // Bien: se cierra y se vacía. Mal: se conserva lo escrito para corregirlo (el estado ya se recargó)
    const r = await enviar(() => onConfirmar(justificacion.trim()));
    if (r?.ok) setJustificacion('');
  }

  if (retirada) return <AvisoRetirada onCerrar={() => setRetirada(false)} />;
  if (!disponible) return null;
  if (!abierta) {
    return <button type="button" className="boton boton-secundario" disabled={ocupada} onClick={() => setAbierta(true)}>{etiqueta}</button>;
  }
  return (
    <div className="confirmacion" role="group" aria-label={`Confirmar: ${etiqueta}`}>
      {explicacion && <p id={`${id}-exp`}>{explicacion}</p>}
      <label className="campo"><span>Justificación (mínimo {minimo} caracteres, queda en la auditoría)</span>
        <textarea rows={2} maxLength={maximo} value={justificacion} aria-describedby={explicacion ? `${id}-exp` : undefined}
          onChange={(e) => setJustificacion(e.target.value)} /></label>
      <div className="fila">
        <button type="button" className="boton boton-peligro" onClick={confirmarAhora}
          disabled={ocupada || !justificacionValida(justificacion, reglas)}>{enCurso && enCursoTexto ? enCursoTexto : confirmar}</button>
        <button type="button" className="boton boton-secundario" disabled={enCurso} onClick={() => setAbierta(false)}>Volver</button>
      </div>
    </div>
  );
}
