export const LIMITES_BITACORA = [50, 100, 200, 500]; // el servidor acepta de 1 a 500

/** Filtra en el NAVEGADOR las entradas ya recibidas (el servidor no ofrece filtros ni paginación). */
export function filtrarEntradas(entradas, { nivel, texto }) {
  const t = texto.trim().toLocaleLowerCase('es');
  return entradas.filter((e) => (!nivel || e.nivel === nivel) && (!t || String(e.mensaje).toLocaleLowerCase('es').includes(t)));
}

/**
 * Filtros LOCALES de la bitácora (fase 6.7, condición 6) y número de entradas
 * que se piden al servidor (`limite`, su único parámetro).
 */
export default function FiltroBitacora({ niveles, nivel, onNivel, texto, onTexto, limite, onLimite, recibidas, visibles, deshabilitado }) {
  return (
    <fieldset className="panel filtro-bitacora">
      <legend>Filtrar la bitácora</legend>
      <div className="fila">
        <label className="campo"><span>Nivel</span>
          <select value={nivel} onChange={(e) => onNivel(e.target.value)}>
            <option value="">Todos los niveles</option>
            {niveles.map((n) => <option key={n} value={n}>{n}</option>)}
          </select></label>
        <label className="campo"><span>Buscar en el evento</span>
          <input type="search" value={texto} maxLength={60} onChange={(e) => onTexto(e.target.value)} /></label>
        <label className="campo"><span>Entradas que se piden al servidor</span>
          <select value={limite} disabled={deshabilitado} onChange={(e) => onLimite(Number(e.target.value))}>
            {LIMITES_BITACORA.map((l) => <option key={l} value={l}>{`Las ${l} más recientes`}</option>)}
          </select></label>
      </div>
      <p className="nota" role="status">
        Se muestran {visibles} de {recibidas} entradas recibidas. Los filtros se aplican solo en este navegador sobre esas entradas: el servidor no ofrece filtros ni paginación.
      </p>
    </fieldset>
  );
}
