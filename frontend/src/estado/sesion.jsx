import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { crearCliente } from '../api/cliente.js';
import { crearEndpoints } from '../api/endpoints.js';
import { describirError } from '../api/errores.js';

/**
 * Sesión del operador. La identidad la decide el servidor (cookie HttpOnly):
 * aquí solo se guarda lo que devuelve /api/sesion para mostrarlo y para enviar
 * el token anti-CSRF. Sin sesión, la persona es un votante anónimo.
 *
 * Fase 6.5: una RESPUESTA DEL SERVIDOR decide si hay sesión (200 con
 * `autenticado`, o 401 SESION_INVALIDA). Un fallo de conexión o un error 5xx
 * NO es «sin sesión»: se conserva la sesión conocida (no concede nada: el
 * servidor autoriza cada operación), se avisa y se reintenta. En la primera
 * carga sin conexión no se supone que la persona es anónima: la verificación
 * queda pendiente. El vencimiento absoluto (expiraEn) se respeta siempre,
 * también sin conexión.
 */
export const ANONIMA = Object.freeze({ autenticado: false, usuario: null, nombre: null, rol: 'VOTANTE', adminPlataforma: false, debeCambiarContrasena: false });

// Aviso de expiración: a partir de cuántos minutos antes del vencimiento absoluto (expiraEn)
export const AVISO_EXPIRACION_MS = 5 * 60 * 1000;
const MARGEN_VENCIMIENTO_MS = 250;
const REFRESCO_AVISO_MS = 15 * 1000;
// Reintentos de la verificación de la sesión tras un fallo transitorio (espera creciente)
export const REINTENTOS_MS = Object.freeze([5000, 10000, 30000]);

/** ¿La respuesta de /api/sesion es una decisión del servidor sobre la sesión? */
function decisionDelServidor(r) {
  if (r.ok && r.datos && typeof r.datos.autenticado === 'boolean') return { ...ANONIMA, ...r.datos };
  if (r.status === 401 && r.codigo === 'SESION_INVALIDA') return ANONIMA;
  return null; // sin conexión, 5xx o respuesta inesperada: transitorio
}
const vencidaYa = (s) => Boolean(s.autenticado && s.expiraEn && Date.parse(s.expiraEn) <= Date.now());

const SesionContext = createContext(null);

export function SesionProvider({ children }) {
  const [sesion, setSesion] = useState(ANONIMA);
  const [cargando, setCargando] = useState(true); // true hasta la primera DECISIÓN del servidor
  const [comprobada, setComprobada] = useState(false); // el primer intento terminó (bien o mal)
  const [conexion, setConexion] = useState('ok'); // 'ok' | 'sin_conexion'
  const [vencida, setVencida] = useState(false);
  const [ahora, setAhora] = useState(() => Date.now());
  const autenticadaAntes = useRef(false);
  const actual = useRef(ANONIMA);
  const reintento = useRef({ intento: 0, temporizador: null });

  const aplicar = useCallback((nueva) => {
    // Si se tenía sesión y ya no la hay, se avisa (expiró, se revocó o se cerró por inactividad)
    if (autenticadaAntes.current && !nueva.autenticado) setVencida(true);
    autenticadaAntes.current = Boolean(nueva.autenticado);
    actual.current = nueva;
    setSesion(nueva);
  }, []);

  const consultar = useCallback(async () => {
    clearTimeout(reintento.current.temporizador);
    const r = await crearEndpoints(crearCliente()).consultarSesion();
    const decision = decisionDelServidor(r);
    setComprobada(true);
    if (decision) {
      reintento.current.intento = 0;
      setConexion('ok');
      aplicar(decision);
      setCargando(false);
      return;
    }
    // Transitorio: se conserva la sesión conocida, salvo que su vencimiento absoluto ya haya pasado
    if (vencidaYa(actual.current)) { aplicar(ANONIMA); setCargando(false); }
    setConexion('sin_conexion');
    const espera = REINTENTOS_MS[Math.min(reintento.current.intento, REINTENTOS_MS.length - 1)];
    reintento.current.intento += 1;
    reintento.current.temporizador = setTimeout(() => { consultar(); }, espera);
  }, [aplicar]);
  useEffect(() => {
    consultar();
    const r = reintento.current;
    return () => clearTimeout(r.temporizador);
  }, [consultar]);

  // El cliente solo depende del token anti-CSRF: así no se rehace (ni se vuelven a pedir los datos) cada vez que se renueva la sesión
  const csrf = sesion.csrf;
  const cliente = useMemo(() => crearCliente({ csrf }, { alInvalidarSesion: consultar }), [csrf, consultar]);
  const api = useMemo(() => crearEndpoints(cliente), [cliente]);

  const iniciar = useCallback(async (usuario, contrasena) => {
    const r = await api.iniciarSesion(usuario, contrasena);
    if (!r.ok) return { ok: false, mensaje: describirError(r, 'No se pudo iniciar sesión').mensaje };
    autenticadaAntes.current = true;
    setVencida(false);
    setConexion('ok');
    setCargando(false);
    const nueva = { ...ANONIMA, ...r.datos };
    actual.current = nueva;
    setSesion(nueva);
    return { ok: true };
  }, [api]);

  const cerrar = useCallback(async () => {
    await api.cerrarSesion();
    autenticadaAntes.current = false; // cierre voluntario: no es un vencimiento
    await consultar();
  }, [api, consultar]);

  // Vencimiento absoluto (expiraEn): aviso previo y, al llegar, la sesión se da por terminada AQUÍ
  // (el servidor ya la rechaza, haya o no conexión) y se vuelve a consultar al servidor.
  // La inactividad la controla solo el servidor; si cierra la sesión, la siguiente petición lo detecta.
  const expiraMs = sesion.autenticado && sesion.expiraEn ? Date.parse(sesion.expiraEn) : NaN;
  useEffect(() => {
    if (!Number.isFinite(expiraMs)) return undefined;
    setAhora(Date.now());
    const refresco = setInterval(() => setAhora(Date.now()), REFRESCO_AVISO_MS);
    const espera = Math.min(Math.max(0, expiraMs - Date.now()) + MARGEN_VENCIMIENTO_MS, 2 ** 31 - 1);
    const vencimiento = setTimeout(() => {
      if (vencidaYa(actual.current)) aplicar(ANONIMA);
      consultar();
    }, espera);
    // Aviso puntual en el momento exacto en que entra en la ventana de aviso
    const hastaAviso = expiraMs - AVISO_EXPIRACION_MS - Date.now();
    const aviso = hastaAviso > 0 && hastaAviso < 2 ** 31 ? setTimeout(() => setAhora(Date.now()), hastaAviso) : null;
    return () => { clearInterval(refresco); clearTimeout(vencimiento); if (aviso) clearTimeout(aviso); };
  }, [expiraMs, consultar, aplicar]);

  const restanteMs = Number.isFinite(expiraMs) ? expiraMs - ahora : null;

  const valor = useMemo(() => ({
    sesion, cargando, comprobada, api, iniciar, cerrar, consultar,
    // Sin conexión con el servidor al verificar la sesión; `verificacionPendiente`: aún no hubo ninguna decisión
    sinConexion: conexion === 'sin_conexion', verificacionPendiente: cargando && conexion === 'sin_conexion',
    restanteMs, porVencer: restanteMs !== null && restanteMs <= AVISO_EXPIRACION_MS,
    vencida, descartarVencida: () => setVencida(false),
  }), [sesion, cargando, comprobada, api, iniciar, cerrar, consultar, conexion, restanteMs, vencida]);

  return <SesionContext.Provider value={valor}>{children}</SesionContext.Provider>;
}

export function useSesion() {
  const v = useContext(SesionContext);
  if (!v) throw new Error('useSesion debe usarse dentro de SesionProvider');
  return v;
}

/** Endpoints de la API con la sesión vigente. */
export const useApi = () => useSesion().api;
