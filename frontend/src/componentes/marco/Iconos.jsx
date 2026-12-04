/**
 * Iconos de trazo (24×24) de la navegación, los indicadores y los estados.
 * Siempre decorativos: el texto que los acompaña es el nombre accesible.
 */
const TRAZOS = {
  votar: 'M4 13.5 9 18.5l11-12M4 4h10M4 8h6',
  mesa: 'M3 10h18M5 10v9M19 10v9M8 6h8',
  eleccion: 'M3 11 12 4l9 7M5 10v10h14V10',
  procesos: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  urna: 'M4 9h16v11H4zM8 9V4h8v5M9 13h6',
  resultados: 'M4 19h16M7 16V9M12 16V5M17 16v-4',
  auditoria: 'M12 3 4 6v6c0 4.6 3.4 8 8 9 4.6-1 8-4.4 8-9V6l-8-3ZM9 12l2 2 4-4',
  jurados: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2 20c0-3.3 2.7-6 6-6s6 2.7 6 6M17 11a3 3 0 1 0 0-6M22 20c0-3-2-5.4-4.8-5.9',
  administracion: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1',
  sesion: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21c0-4.4 3.6-8 8-8s8 3.6 8 8',
  candado: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  escudo: 'M12 3 4 6v6c0 4.6 3.4 8 8 9 4.6-1 8-4.4 8-9V6l-8-3Z',
  reloj: 'M12 8v4l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  check: 'm5 12 5 5 9-10',
  info: 'M12 11v5M12 8h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  alerta: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z',
  base: 'M4 6c0 1.7 3.6 3 8 3s8-1.3 8-3-3.6-3-8-3-8 1.3-8 3ZM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  archivo: 'M4 7h16v13H4zM8 7V4h8v3M10 12h4',
  flecha: 'M5 12h14M13 6l6 6-6 6',
  documento: 'M3 5h18v14H3zM7 10h4M7 14h6M16 10h1',
  movil: 'M7 2h10v20H7zM11 18h2',
  persona: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21c0-4.4 3.6-8 8-8s8 3.6 8 8',
  firma: 'M3 17c3-1 4-6 7-6s1 6 4 6 3-3 4-3l3 3M3 21h18',
};

export default function Icono({ nombre, className = 'icono' }) {
  const d = TRAZOS[nombre];
  if (!d) return null;
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}
