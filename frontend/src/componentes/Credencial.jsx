import { useEffect, useRef, useState } from 'react';
import { etiquetaDeRol } from '../contexto.js';
import { useSesion } from '../estado/sesion.jsx';
import { IconoMarca } from './marco/Marca.jsx';
import Icono from './marco/Iconos.jsx';

/** «7 h 52 min», «12 min», «menos de 1 min» (vencimiento absoluto que informa el servidor). */
export function restanteLegible(ms) {
  if (ms === null || !Number.isFinite(ms)) return null;
  const minutos = Math.max(0, Math.floor(ms / 60000));
  if (minutos < 1) return 'menos de 1 min';
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

/**
 * Pantalla de acceso de operadores (administrador, auditor, jurado), a pantalla
 * completa sobre la vista actual: al entrar se vuelve a la MISMA dirección (un
 * enlace directo a una vista protegida se muestra con la nueva credencial).
 * Los votantes no inician sesión. Las credenciales las valida el servidor; la
 * pantalla nunca muestra ni sugiere usuarios o contraseñas.
 */
function AccesoOperadores({ sesion, onIniciar, onCancelar }) {
  const [usuario, setUsuario] = useState('');
  const [contrasena, setContrasena] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const campoUsuario = useRef(null);

  useEffect(() => { campoUsuario.current?.focus(); }, []);
  useEffect(() => {
    const alPulsar = (e) => { if (e.key === 'Escape' && !enviando) onCancelar(); };
    document.addEventListener('keydown', alPulsar);
    return () => document.removeEventListener('keydown', alPulsar);
  }, [enviando, onCancelar]);

  async function entrar(e) {
    e.preventDefault();
    setEnviando(true); setError('');
    const r = await onIniciar(usuario.trim(), contrasena);
    setEnviando(false);
    if (!r.ok) setError(r.mensaje);
  }

  return (
    <div className="acceso-capa" role="dialog" aria-modal="true" aria-labelledby="titulo-acceso">
      <section className="acceso-marca" aria-label="SecureBallot">
        <span className="marca">
          <IconoMarca />
          <span className="marca-texto">
            <span className="marca-nombre">SecureBallot</span>
            <span className="marca-subtitulo">Entorno de operadores</span>
          </span>
        </span>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <h2>Gestión electoral con trazabilidad en cada paso</h2>
          <p className="lead">Jurados, auditores y administradores operan la jornada. Cada acción depende de tu rol y del estado de la elección, y queda registrada en la auditoría.</p>
          <ul className="acceso-garantias">
            <li><span className="icono-caja"><Icono nombre="candado" className="icono icono-chico" /></span>Sesión con cookie protegida y token anti-CSRF</li>
            <li><span className="icono-caja"><Icono nombre="escudo" className="icono icono-chico" /></span>Permisos decididos por el servidor según rol y estado</li>
            <li><span className="icono-caja"><Icono nombre="reloj" className="icono icono-chico" /></span>Cierre por inactividad y límite de intentos fallidos</li>
          </ul>
        </div>
        <p className="acceso-pie">Demostración académica · cuentas y datos ficticios · no apta para elecciones reales</p>
      </section>

      <div className="acceso-formulario">
        <div className="acceso-columna">
          <div className="acceso-tarjeta">
            <div>
              <h2 id="titulo-acceso">Acceso de operadores</h2>
              <p className="nota">Los votantes no inician sesión.</p>
            </div>
            <form className="credencial-form" onSubmit={entrar}>
              <label><span>Usuario</span>
                <input ref={campoUsuario} type="text" autoComplete="username" value={usuario} maxLength={40}
                  onChange={(e) => setUsuario(e.target.value)} /></label>
              <label><span>Contraseña</span>
                <input type="password" autoComplete="current-password" value={contrasena} maxLength={128} onChange={(e) => setContrasena(e.target.value)} /></label>
              {error && <p className="credencial-error" role="alert">{error}</p>}
              <button type="submit" className="boton" disabled={enviando || !usuario.trim() || !contrasena} aria-busy={enviando}>
                {enviando ? 'Entrando…' : 'Entrar'}
              </button>
              <button type="button" className="boton boton-secundario" disabled={enviando} onClick={onCancelar}>Cancelar</button>
            </form>
          </div>
          <p className="nota credencial-nota">Las cuentas las crea el administrador de la plataforma. La primera vez, la contraseña temporal del administrador aparece en la consola del servidor.</p>
        </div>
      </div>
    </div>
  );
}

/**
 * Credencial actual. Sin sesión: «Votante (sin sesión)» y el acceso de
 * operadores. Con sesión (barra lateral): usuario, rol, mesa, vencimiento y
 * cierre de sesión.
 */
export default function Credencial() {
  const { sesion, cargando, restanteMs, iniciar: onIniciar, cerrar: onCerrar } = useSesion();
  const [abierto, setAbierto] = useState(false);

  // Sin decisión del servidor todavía: no se presenta a la persona como votante anónimo
  if (cargando) {
    return <div className="credencial" role="group" aria-label="Sesión"><span className="credencial-dato">Comprobando la sesión…</span></div>;
  }

  if (sesion.autenticado) {
    const vence = restanteLegible(restanteMs);
    return (
      <div className="credencial" role="group" aria-label="Sesión del operador">
        <span className="sesion-activa">Sesión activa</span>
        <span className="credencial-dato">
          <strong>{sesion.nombre || sesion.usuario}</strong> · {etiquetaDeRol(sesion.rol)}
        </span>
        {vence && <span className="sesion-vence">Vence en {vence} · la inactividad también la cierra</span>}
        <button type="button" className="boton boton-secundario boton-chico" onClick={onCerrar}>Cerrar sesión</button>
      </div>
    );
  }

  async function iniciar(usuario, contrasena) {
    const r = await onIniciar(usuario, contrasena);
    if (r.ok) setAbierto(false);
    return r;
  }

  return (
    <div className="credencial" role="group" aria-label="Acceso de operadores">
      <span className="credencial-dato">Votante (sin sesión)</span>
      {!abierto && (
        <button type="button" className="boton boton-secundario boton-chico" onClick={() => setAbierto(true)}>Acceso de operadores</button>
      )}
      {abierto && <AccesoOperadores sesion={sesion} onIniciar={iniciar} onCancelar={() => setAbierto(false)} />}
    </div>
  );
}
