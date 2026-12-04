import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useSesion } from './sesion.jsx';
import { describirError } from '../api/errores.js';

/**
 * Elección que se está gestionando (la de la dirección /elecciones/:id).
 * Se pide al servidor al entrar, al cambiar la identidad y tras cada operación
 * (recargar). `puede(op)` solo consulta `accionesPermitidas`, que calcula el
 * servidor según los roles de la persona EN ESTA elección y su estado.
 */
const VACIO = Object.freeze({
  id: null, eleccion: null, error: '', cargando: false, recargar: async () => null,
  estado: null, acciones: [], puede: () => false, misRoles: [], misMesas: [],
});
const EleccionContext = createContext(VACIO);

export function EleccionProvider({ children }) {
  const { id } = useParams();
  const { api, sesion } = useSesion();
  const [eleccion, setEleccion] = useState(null);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(true);
  const peticion = useRef(0);

  const recargar = useCallback(async () => {
    const n = ++peticion.current;
    const r = await api.eleccion(id);
    if (n !== peticion.current) return r;
    if (r.ok && r.datos) { setEleccion(r.datos); setError(''); } else { setEleccion(null); setError(describirError(r, 'No se pudo cargar la elección').mensaje); }
    setCargando(false);
    return r;
  }, [api, id]);

  const identidad = `${sesion.autenticado}|${sesion.usuario}`;
  useEffect(() => { setCargando(true); recargar(); }, [id, identidad]); // eslint-disable-line react-hooks/exhaustive-deps

  const valor = useMemo(() => {
    const acciones = eleccion?.accionesPermitidas ?? [];
    return {
      id, eleccion, error, cargando, recargar,
      estado: eleccion?.estado ?? null, acciones, puede: (op) => acciones.includes(op),
      misRoles: eleccion?.misRoles ?? [], misMesas: eleccion?.misMesas ?? [],
    };
  }, [id, eleccion, error, cargando, recargar]);

  return <EleccionContext.Provider value={valor}>{children}</EleccionContext.Provider>;
}

/** Elección actual (fuera de /elecciones/:id devuelve un valor vacío). */
export const useEleccion = () => useContext(EleccionContext);
