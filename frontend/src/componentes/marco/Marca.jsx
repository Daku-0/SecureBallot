import { Link } from 'react-router-dom';

/**
 * Identidad de SecureBallot: escudo con la ranura de la urna y una marca de
 * verificación. El texto «SecureBallot» es el nombre accesible del enlace al inicio.
 */
export function IconoMarca({ tamano = 38 }) {
  return (
    <svg className="marca-icono" width={tamano} height={tamano} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <path d="M20 2.5 34.5 8v11.2c0 9-6.1 15.9-14.5 18.3C11.6 35.1 5.5 28.2 5.5 19.2V8L20 2.5Z" className="marca-escudo" />
      <rect x="13" y="10.5" width="14" height="3" rx="1.5" className="marca-ranura" />
      <path d="m13.6 21.4 4.6 4.6 8.4-9.2" className="marca-check" />
    </svg>
  );
}

export default function Marca({ subtitulo = 'Votación electrónica' }) {
  return (
    <Link className="marca" to="/" aria-label="SecureBallot, inicio">
      <IconoMarca />
      <span className="marca-texto">
        <span className="marca-nombre">SecureBallot</span>
        <span className="marca-subtitulo" aria-hidden="true">{subtitulo}</span>
      </span>
    </Link>
  );
}
