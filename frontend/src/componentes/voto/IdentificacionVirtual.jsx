import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

const MINUTO = 60000;

/**
 * Plazo APROXIMADO del código: el servidor solo informa `venceEnMinutos` al
 * enviarlo. No se muestran segundos ni se afirma que el código siga vigente
 * (puede haberse consumido, bloqueado o reemplazado): solo el servidor lo sabe.
 */
export function plazoAproximado(envio, ahora = Date.now()) {
  if (!envio || !Number.isFinite(envio.venceEnMinutos)) return null;
  const restantes = Math.ceil(envio.venceEnMinutos - (ahora - envio.enviadoEn) / MINUTO);
  if (restantes <= 0) return 'Es posible que el código ya haya vencido. Si el servidor lo rechaza, pide otro.';
  return `El código vence aproximadamente en ${restantes} ${restantes === 1 ? 'minuto' : 'minutos'} desde que se pidió. Si no llega o caduca, pide otro.`;
}

/** Identificación del canal virtual: código de verificación (OTP) enviado al contacto registrado. */
export default function IdentificacionVirtual({ documentoValido, otp, onOtp, envio, pidiendo, onPedirCodigo }) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    if (!envio) return undefined;
    setAhora(Date.now());
    const t = setInterval(() => setAhora(Date.now()), 15000);
    return () => clearInterval(t);
  }, [envio]);
  const plazo = plazoAproximado(envio, ahora);

  return (
    <div className="campo">
      <span>Código de verificación</span>
      <div className="fila">
        <input aria-label="Código de verificación" inputMode="numeric" autoComplete="one-time-code" value={otp} placeholder="6 dígitos"
          onChange={(e) => onOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        <button type="button" className="boton boton-secundario" disabled={!documentoValido || pidiendo} onClick={onPedirCodigo}>
          {pidiendo ? 'Enviando…' : 'Enviar código'}
        </button>
      </div>
      {envio?.mensaje && <small>{envio.mensaje}</small>}
      {plazo && <small className="plazo-codigo">{plazo}</small>}
      {envio && (
        <small>
          El SMS es simulado: ábrelo en el <Link to="/telefono" target="_blank" rel="noopener">teléfono simulado</Link> con el número registrado en el padrón.
        </small>
      )}
    </div>
  );
}
