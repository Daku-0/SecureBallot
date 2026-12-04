import { useSesion } from '../estado/sesion.jsx';

/**
 * Mientras no hay una decisión del servidor sobre la sesión. Si la primera
 * comprobación falló por conexión (o un error del servidor), NO se supone que la
 * persona es anónima: se dice que la verificación está pendiente y se ofrece reintentar.
 */
export default function VerificacionSesion() {
  const { verificacionPendiente, consultar } = useSesion();
  if (!verificacionPendiente) return <div className="cuerpo" style={{ paddingTop: 32 }}><p className="nota" role="status">Comprobando la sesión…</p></div>;
  return (
    <div className="cuerpo" style={{ paddingTop: 32 }}><div className="aviso aviso-error" role="alert">
      <strong>No se pudo comprobar la sesión:</strong> no hay conexión con el servidor o este no responde.
      {' '}Se reintentará automáticamente.{' '}
      <button type="button" className="boton boton-secundario boton-chico" onClick={consultar}>Reintentar ahora</button>
    </div></div>
  );
}
