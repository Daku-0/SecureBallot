import { useCallback, useEffect, useRef, useState } from 'react';

/** Carga datos del servidor: { datos, fallo, cargando, recargar }. `fn` devuelve una respuesta normalizada. */
export function useCarga(fn, deps = []) {
  const [datos, setDatos] = useState(null);
  const [fallo, setFallo] = useState(null);
  const [cargando, setCargando] = useState(true);
  const n = useRef(0);
  const recargar = useCallback(async () => {
    const id = ++n.current;
    setCargando(true);
    const r = await fn();
    if (id !== n.current) return r;
    if (r.ok) { setDatos(r.datos); setFallo(null); } else setFallo(r);
    setCargando(false);
    return r;
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { recargar(); }, [recargar]);
  return { datos, fallo, cargando, recargar };
}
