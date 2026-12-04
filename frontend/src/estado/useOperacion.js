import { useCallback, useRef, useState } from 'react';
import { useEleccion } from './eleccion.jsx';

/**
 * Ejecución de una operación del servidor desde una vista:
 *  - una sola a la vez (un doble clic no envía dos peticiones);
 *  - `enCurso` dice cuál se está ejecutando (para su texto de carga y aria-busy);
 *  - al terminar, BIEN O MAL, se recarga el estado de la elección (y lo que
 *    indique `alTerminar`): si falló porque el estado cambió, la vista se
 *    actualiza con lo que dice el servidor;
 *  - el resultado queda en `fallo` (respuesta normalizada) o `exito` (texto).
 */
export function useOperacion({ alTerminar } = {}) {
  const { recargar } = useEleccion();
  const [enCurso, setEnCurso] = useState(null);
  const [fallo, setFallo] = useState(null);
  const [exito, setExito] = useState('');
  const ocupada = useRef(false);

  const ejecutar = useCallback(async (nombre, accion, { mensajeExito } = {}) => {
    if (ocupada.current) return { ok: false, ignorada: true };
    ocupada.current = true;
    setEnCurso(nombre); setFallo(null); setExito('');
    let r;
    try {
      r = await accion();
    } catch (error) {
      r = { ok: false, status: 0, codigo: null, motivo: null, mensaje: error?.message || null, datos: null };
    }
    if (r.ok) setExito(r.mensaje || mensajeExito || 'Operación realizada'); else setFallo(r);
    try {
      await recargar();
      if (alTerminar) await alTerminar(r);
    } finally {
      ocupada.current = false;
      setEnCurso(null);
    }
    return r;
  }, [recargar, alTerminar]);

  const limpiar = useCallback(() => { setFallo(null); setExito(''); }, []);

  return { ejecutar, enCurso, ocupada: enCurso !== null, fallo, exito, limpiar };
}
