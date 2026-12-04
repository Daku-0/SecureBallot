require('./config-entorno');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { HttpError, enviarJson, leerJson, CABECERAS_SEGURAS } = require('./http-utils');
const { leerIdentidad } = require('./identidad');
const { rutas } = require('./rutas');
const { abrirBaseDatos } = require('./bd/conexion');
const { Auditoria } = require('./auditoria');
const { AlmacenSesiones } = require('./sesiones');
const { ServicioOperadores } = require('./servicios/operadores');
const { ServicioElecciones } = require('./servicios/elecciones');
const { ServicioEstructura } = require('./servicios/estructura');
const { ServicioCandidatos } = require('./servicios/candidatos');
const { ServicioVotantes } = require('./servicios/votantes');
const { ServicioPersonal } = require('./servicios/personal');
const { ServicioVotacion } = require('./servicios/votacion');
const { ServicioEscrutinio } = require('./servicios/escrutinio');
const { PublicadorEventosEleccion, EVENTOS } = require('./eventos/publicador-eventos');
const { InvalidadorRevision, CierreAutomaticoEleccion } = require('./eventos/observadores');
const { ErrorAccesoResultados } = require('../Semana10_Proxy');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json',
};

// Errores que lanzan los TRIGGERS de la base (defensa en profundidad) -> 409 con código propio
const ERRORES_BD = /\b(ELECCION_BLOQUEADA|TRANSICION_NO_PERMITIDA|ESCRUTINIO_INMUTABLE|ELECCION_NO_SE_BORRA|MESA_NO_SE_REABRE|ELECCION_NO_EN_CURSO|OPCION_NO_SE_BORRA|ASIGNACION_NO_SE_BORRA|ASIGNACION_INMUTABLE|VOTACION_NO_DISPONIBLE|PARTICIPACION_INMUTABLE|CONTEO_PROTEGIDO|COMPROBANTE_INMUTABLE|AUDITORIA_INMUTABLE)\b/;

function servirEstatico(req, res, carpeta) {
  if (!carpeta || !fs.existsSync(path.join(carpeta, 'index.html'))) return false;
  const raiz = path.resolve(carpeta);
  let ruta;
  try { ruta = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { throw new HttpError(400, 'Ruta mal formada', 'RUTA_INVALIDA'); }
  if (ruta.includes('\0')) throw new HttpError(400, 'Ruta mal formada', 'RUTA_INVALIDA');
  let archivo = path.resolve(raiz, `.${ruta}`);
  if (archivo !== raiz && !archivo.startsWith(raiz + path.sep)) return false;
  if (!fs.existsSync(archivo) || fs.statSync(archivo).isDirectory()) archivo = path.join(raiz, 'index.html'); // SPA
  res.writeHead(200, {
    ...CABECERAS_SEGURAS,
    'Cache-Control': archivo.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    'Content-Type': MIME[path.extname(archivo)] || 'application/octet-stream',
  });
  fs.createReadStream(archivo).pipe(res);
  return true;
}

function crearServicios(bd) {
  const auditoria = new Auditoria(bd);
  auditoria.conectarLogger(); // el Singleton de la semana 3 escribe en la base
  const operadores = new ServicioOperadores(bd, auditoria);
  // OBSERVER: un publicador por aplicación; las suscripciones se crean una sola vez, aquí
  const eventos = new PublicadorEventosEleccion(bd);
  const elecciones = new ServicioElecciones(bd, auditoria, eventos);
  eventos.suscribir(EVENTOS.CONFIGURACION_MODIFICADA, new InvalidadorRevision(bd, auditoria));
  eventos.suscribir(EVENTOS.MESA_CERRADA, new CierreAutomaticoEleccion(elecciones));
  return {
    auditoria, operadores, elecciones, eventos,
    estructura: new ServicioEstructura(bd, auditoria, elecciones, eventos),
    candidatos: new ServicioCandidatos(bd, auditoria, elecciones, eventos),
    votantes: new ServicioVotantes(bd, auditoria, elecciones, eventos),
    personal: new ServicioPersonal(bd, auditoria, elecciones),
    votacion: new ServicioVotacion(bd, auditoria, elecciones, eventos),
    escrutinio: new ServicioEscrutinio(bd, auditoria, elecciones),
  };
}

function crearApp({ carpetaEstatica, bd = abrirBaseDatos(), modo = process.env.SB_MODO || 'produccion', smsSimulado = process.env.SB_SMS_SIMULADO !== 'no' } = {}) {
  const s = crearServicios(bd);
  const claveInicial = s.operadores.asegurarAdministradorInicial();
  const ctx = { bd, s, modo, smsSimulado, sesiones: new AlmacenSesiones(bd, s.operadores) };

  const servidor = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (!url.pathname.startsWith('/api/')) {
        if (req.method === 'GET' && servirEstatico(req, res, carpetaEstatica)) return;
        throw new HttpError(404, 'Ruta no encontrada', 'NO_ENCONTRADA');
      }
      const coincide = rutas.filter((r) => r.patron.test(url.pathname));
      const ruta = coincide.find((r) => r.metodo === req.method);
      if (!ruta) {
        throw new HttpError(coincide.length ? 405 : 404, coincide.length ? 'Método no permitido' : 'Ruta no encontrada', coincide.length ? 'METODO_NO_PERMITIDO' : 'NO_ENCONTRADA');
      }
      const valores = url.pathname.match(ruta.patron).slice(1);
      let params;
      try { params = Object.fromEntries(ruta.nombres.map((n, i) => [n, decodeURIComponent(valores[i])])); } catch { throw new HttpError(400, 'Ruta mal formada', 'RUTA_INVALIDA'); }

      const identidad = leerIdentidad(req, ctx.sesiones);
      if (req.method !== 'GET' && identidad.sesion && !ruta.sinCsrf && !ctx.sesiones.csrfValido(identidad.sesion, req.headers['x-csrf-token'])) {
        throw new HttpError(403, 'Falta o no es válido el token anti-CSRF de la sesión', 'CSRF_INVALIDO');
      }
      if (identidad.debeCambiarContrasena && !ruta.sinCambioContrasena) {
        throw new HttpError(403, 'Debes cambiar tu contraseña temporal antes de continuar', 'CAMBIO_CONTRASENA_REQUERIDO');
      }
      const cuerpo = req.method === 'GET' ? {} : await leerJson(req, ruta.limiteBytes);
      const eleccionId = /^\/api\/(publico\/)?elecciones\/\d+/.test(url.pathname) ? Number(params.id) : null;
      const respuesta = Auditoria.conContexto({ eleccionId, actor: identidad.usuario },
        () => ruta.manejador({ ctx, s, req, url, query: url.searchParams, params, cuerpo, identidad }));
      enviarJson(res, respuesta.status, respuesta.cuerpo, respuesta.cabeceras);
    } catch (error) {
      if (res.headersSent) { res.end(); return; }
      if (error instanceof HttpError) return enviarJson(res, error.status, { exito: false, codigo: error.codigo, mensaje: error.message });
      if (error instanceof ErrorAccesoResultados) return enviarJson(res, 403, { exito: false, codigo: error.codigo, mensaje: error.message });
      const bdError = String(error?.message || '').match(ERRORES_BD);
      if (bdError) return enviarJson(res, 409, { exito: false, codigo: bdError[1], mensaje: 'La base de datos rechazó la modificación por las reglas de integridad electoral' });
      console.error('Error interno:', error);
      enviarJson(res, 500, { exito: false, codigo: 'ERROR_INTERNO', mensaje: 'Ocurrió un error interno' });
    }
  });

  return { servidor, ctx, claveInicial };
}

module.exports = { crearApp, crearServicios };
