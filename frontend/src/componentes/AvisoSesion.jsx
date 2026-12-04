import { useSesion } from '../estado/sesion.jsx';
import Aviso from './Aviso.jsx';

/** Aviso de expiración de la sesión y de sesión terminada por el servidor. */
export default function AvisoSesion() {
  const { sesion, cargando, sinConexion, consultar, porVencer, restanteMs, vencida, descartarVencida } = useSesion();
  if (vencida && !sesion.autenticado) {
    return (
      <div className="aviso-sesion">
        <Aviso tipo="error">
          <strong>Tu sesión terminó</strong> (venció, se cerró por inactividad o fue revocada). Vuelve a iniciar sesión con «Acceso de operadores» para continuar.
          {' '}<button type="button" className="boton boton-secundario boton-chico" onClick={descartarVencida}>Entendido</button>
        </Aviso>
      </div>
    );
  }
  // Sesión conocida y sin conexión al comprobarla: se conserva (el servidor autoriza cada operación)
  if (sinConexion && !cargando) {
    return (
      <div className="aviso-sesion">
        <Aviso tipo="error">
          <strong>Sin conexión con el servidor.</strong> No se pudo comprobar la sesión; se reintentará automáticamente.
          {' '}<button type="button" className="boton boton-secundario boton-chico" onClick={consultar}>Reintentar ahora</button>
        </Aviso>
      </div>
    );
  }
  if (sesion.autenticado && porVencer) {
    const minutos = Math.max(0, Math.ceil(restanteMs / 60000));
    return (
      <div className="aviso-sesion">
        <Aviso>
          <strong>Tu sesión vence {minutos <= 1 ? 'en menos de un minuto' : `en ${minutos} minutos`}.</strong>
          {' '}Termina lo que estés haciendo; después tendrás que volver a iniciar sesión.
        </Aviso>
      </div>
    );
  }
  return null;
}
