import { vi } from 'vitest';

/** Sustituye fetch por una tabla "METODO /ruta" -> { status, json } (o función). Devuelve el registro de llamadas. */
export function simularApi(tabla) {
  const llamadas = [];
  globalThis.fetch = vi.fn(async (url, opciones = {}) => {
    const metodo = opciones.method || 'GET';
    const ruta = String(url).split('?')[0];
    llamadas.push({ metodo, ruta, url: String(url), cabeceras: opciones.headers || {}, cuerpo: opciones.body ? JSON.parse(opciones.body) : undefined });
    const manejador = tabla[`${metodo} ${ruta}`];
    if (!manejador) return { ok: false, status: 404, json: async () => ({ exito: false, codigo: 'NO_ENCONTRADA', mensaje: `Sin simulación para ${metodo} ${ruta}` }) };
    const { status = 200, json } = typeof manejador === 'function' ? manejador(llamadas.at(-1)) : manejador;
    return { ok: status < 400, status, json: async () => json };
  });
  return llamadas;
}

export const ANONIMA = { autenticado: false, usuario: null, rol: 'VOTANTE', modo: 'produccion' };
export const sesionDe = (usuario, { adminPlataforma = false, debeCambiarContrasena = false } = {}) => ({
  autenticado: true, usuario, nombre: usuario, adminPlataforma, rol: adminPlataforma ? 'ADMIN_PLATAFORMA' : 'OPERADOR',
  debeCambiarContrasena, csrf: 'token-csrf', expiraEn: new Date(Date.now() + 8 * 3600e3).toISOString(), modo: 'produccion',
});
export const ok = (datos, mensaje) => ({ json: { exito: true, mensaje, datos } });

export const ELECCION = {
  id: 7, nombre: 'Consejo Estudiantil', descripcion: 'Representante', tipo: 'ESTUDIANTIL', modalidad: 'MIXTA', estado: 'BORRADOR',
  fechaInscripcion: null, fechaPreparacion: null, fechaApertura: '2026-12-04T12:00:00.000Z', fechaCierre: '2026-12-05T01:00:00.000Z',
  reglas: { votoEnBlanco: true, mesaAsignadaObligatoria: false, otpMinutos: 5, otpMaxIntentos: 5, otpMaxEmisiones: 3, condiciones: '' },
  totales: { mesasPresenciales: 2, mesasCerradas: 0, totalMesas: 3, urnaVirtual: true, unidades: 3, opciones: 2, votantes: 4 },
  misRoles: ['ADMIN_ELECTORAL'], misMesas: [], accionesPermitidas: [], revision: { errores: [], advertencias: [], lista: true },
  justificacion: { minimo: 10, maximo: 500 },
};

export const TARJETON = {
  mesa: 'Mesa 1', mesaId: 2, votoBlanco: 'VOTO_BLANCO', instanciasCompartidas: 2,
  opciones: [
    { posicion: 1, codigo: '11', nombre: 'Ana Pérez', partido: 'Lista Verde', propuesta: 'Bienestar' },
    { posicion: 2, codigo: '12', nombre: 'Luis Gómez', partido: 'Lista Azul', propuesta: 'Deporte' },
  ],
};
