import { Link } from 'react-router-dom';
import Icono from '../marco/Iconos.jsx';

/** Ilustración decorativa: urna con el escudo de SecureBallot. */
function Ilustracion() {
  return (
    <svg viewBox="0 0 360 320" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="bv-urna" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2f6bff" />
          <stop offset="1" stopColor="#1a3fae" />
        </linearGradient>
        <linearGradient id="bv-tapa" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4d82ff" />
          <stop offset="1" stopColor="#2a5be0" />
        </linearGradient>
      </defs>
      <ellipse cx="180" cy="292" rx="140" ry="16" fill="#061032" opacity="0.45" />
      <rect x="150" y="26" width="96" height="118" rx="10" fill="#ffffff" transform="rotate(8 198 85)" />
      <g transform="rotate(8 198 85)" stroke="#c9d6f5" strokeWidth="6" strokeLinecap="round">
        <path d="M168 58h46M168 78h60M168 98h38" />
      </g>
      <path d="M180 120h0" />
      <rect x="62" y="132" width="236" height="150" rx="18" fill="url(#bv-urna)" />
      <path d="M50 120h260l-14 26H64Z" fill="url(#bv-tapa)" />
      <rect x="126" y="128" width="108" height="9" rx="4.5" fill="#0a1736" />
      <path d="M180 170l38 14v22c0 24-16 41-38 48-22-7-38-24-38-48v-22Z" fill="#ffffff" opacity="0.96" />
      <path d="m163 210 12 12 23-26" fill="none" stroke="#1f5eff" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="300" cy="64" r="6" fill="#4ade9c" />
      <circle cx="52" cy="84" r="4" fill="#9db8ff" />
      <circle cx="318" cy="210" r="3.5" fill="#9db8ff" />
    </svg>
  );
}

/**
 * Bienvenida pública (prototipo aprobado). Los datos salen de /api/publico/elecciones:
 * cuántas elecciones están recibiendo votos. No afirma nada que el sistema no haga.
 */
export default function Bienvenida({ enCurso, onIniciar }) {
  const abierta = enCurso > 0;
  return (
    <div className="bienvenida">
      <div className="bienvenida-interior">
        <div className="bienvenida-texto">
          <span className={abierta ? 'bienvenida-chip' : 'bienvenida-chip chip-detenida'}>
            {enCurso === null ? 'Consultando elecciones…' : abierta ? `${enCurso} ${enCurso === 1 ? 'elección recibiendo votos' : 'elecciones recibiendo votos'}` : 'Ninguna elección recibiendo votos'}
          </span>
          <div>
            <h1 id="titulo-elegir">Emitir voto</h1>
            <p className="bienvenida-lema">Tu voto cuenta. Revísalo antes de depositarlo.</p>
          </div>
          <p className="bienvenida-info">
            <Icono nombre="candado" />
            <span>Al depositar recibes un comprobante con un código anónimo que no incluye la opción elegida. Quién votó y los conteos se guardan por separado.</span>
          </p>
          <div className="bienvenida-acciones">
            <button type="button" className="boton boton-grande" onClick={onIniciar} disabled={!abierta}>
              Elegir elección <Icono nombre="flecha" />
            </button>
            <Link to="/consultar">Ver resultados publicados</Link>
          </div>
        </div>
        <div className="bienvenida-ilustracion"><Ilustracion /></div>
      </div>
    </div>
  );
}
