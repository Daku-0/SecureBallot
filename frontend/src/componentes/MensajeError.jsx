import Aviso from './Aviso.jsx';
import { describirError } from '../api/errores.js';

/** Error de una respuesta de la API: mensaje del servidor + orientación del catálogo. */
export default function MensajeError({ respuesta, porDefecto, children }) {
  if (!respuesta) return null;
  const { mensaje, orientacion } = describirError(respuesta, porDefecto);
  return (
    <Aviso tipo="error">
      <strong>{mensaje}</strong>
      {orientacion && <span> {orientacion}</span>}
      {children}
    </Aviso>
  );
}
