/**
 * Una función por ruta de la API (backend/rutas/index.js). Aquí solo se
 * construyen las peticiones: permisos, estados y validaciones los decide el servidor.
 */
const q = encodeURIComponent;
const consulta = (obj) => {
  const p = Object.entries(obj).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${q(k)}=${q(v)}`);
  return p.length ? `?${p.join('&')}` : '';
};

export function crearEndpoints(c) {
  const E = (id) => `/api/elecciones/${q(id)}`;
  return {
    // Sesión
    consultarSesion: () => c.get('/api/sesion'),
    iniciarSesion: (usuario, contrasena) => c.post('/api/sesion', { usuario, contrasena }),
    cerrarSesion: () => c.post('/api/sesion/cerrar'),
    cambiarContrasena: (actual, nueva) => c.post('/api/sesion/contrasena', { actual, nueva }),

    // Operadores y auditoría de la plataforma
    operadores: (texto = '') => c.get(`/api/operadores${consulta({ q: texto })}`),
    crearOperador: (datos) => c.post('/api/operadores', datos),
    actualizarOperador: (id, datos) => c.put(`/api/operadores/${q(id)}`, datos),
    restablecerContrasena: (id, contrasena) => c.post(`/api/operadores/${q(id)}/contrasena`, { contrasena }),
    auditoriaPlataforma: (limite = 100) => c.get(`/api/auditoria/plataforma${consulta({ limite })}`),

    // Elecciones y ciclo de vida
    elecciones: () => c.get('/api/elecciones'),
    crearEleccion: (datos) => c.post('/api/elecciones', datos),
    eleccion: (id) => c.get(E(id)),
    actualizarEleccion: (id, datos) => c.put(E(id), datos),
    transicion: (id, accion, cuerpo = {}) => c.post(`${E(id)}/${accion}`, cuerpo), // configurar, borrador, iniciar, cerrar, escrutinio, publicar, notificar, cancelar, archivar, duplicar

    // Estructura
    estructura: (id) => c.get(`${E(id)}/estructura`),
    mesas: (id) => c.get(`${E(id)}/mesas`),
    crearNodo: (id, datos) => c.post(`${E(id)}/nodos`, datos),
    editarNodo: (id, nodo, datos) => c.put(`${E(id)}/nodos/${q(nodo)}`, datos),
    eliminarNodo: (id, nodo) => c.del(`${E(id)}/nodos/${q(nodo)}`),
    crearMesas: (id, datos) => c.post(`${E(id)}/mesas`, datos),
    editarMesa: (id, mesa, datos) => c.put(`${E(id)}/mesas/${q(mesa)}`, datos),
    eliminarMesa: (id, mesa) => c.del(`${E(id)}/mesas/${q(mesa)}`),
    cerrarMesa: (id, mesa) => c.post(`${E(id)}/mesas/${q(mesa)}/cerrar`),
    importarEstructura: (id, filas, confirmar) => c.post(`${E(id)}/estructura/importar`, { filas, confirmar }),

    // Candidatos
    candidatos: (id) => c.get(`${E(id)}/candidatos`),
    crearCandidato: (id, datos) => c.post(`${E(id)}/candidatos`, datos),
    editarCandidato: (id, cand, datos) => c.put(`${E(id)}/candidatos/${q(cand)}`, datos),
    estadoCandidato: (id, cand, estado) => c.post(`${E(id)}/candidatos/${q(cand)}/estado`, { estado }),
    ordenarCandidatos: (id, ids) => c.post(`${E(id)}/candidatos-orden`, { ids }),

    // Padrón
    votantes: (id, filtros = {}) => c.get(`${E(id)}/votantes${consulta(filtros)}`),
    crearVotante: (id, datos) => c.post(`${E(id)}/votantes`, datos),
    editarVotante: (id, v, datos) => c.put(`${E(id)}/votantes/${q(v)}`, datos),
    eliminarVotante: (id, v) => c.del(`${E(id)}/votantes/${q(v)}`),
    inhabilitarVotante: (id, v, justificacion) => c.post(`${E(id)}/votantes/${q(v)}/inhabilitar`, { justificacion }),
    importarVotantes: (id, filas, opciones = {}) => c.post(`${E(id)}/votantes-importar`, { filas, ...opciones }),
    participacion: (id) => c.get(`${E(id)}/participacion`),

    // Personal
    personal: (id, historial = false) => c.get(`${E(id)}/personal${historial ? '?historial=1' : ''}`),
    operadoresDisponibles: (id, texto = '') => c.get(`${E(id)}/operadores-disponibles${consulta({ q: texto })}`),
    asignar: (id, datos) => c.post(`${E(id)}/personal`, datos),
    retirarAsignacion: (id, a, justificacion) => c.post(`${E(id)}/personal/${q(a)}/retirar`, { justificacion }),

    // Votación
    tarjeton: (id, mesa) => c.get(`${E(id)}/tarjeton?mesa=${q(mesa)}`),
    pedirCodigo: (id, documento) => c.post(`${E(id)}/otp`, { documento }),
    votar: (id, voto) => c.post(`${E(id)}/votos`, voto),

    // Resultados y auditoría
    resultados: (id) => c.get(`${E(id)}/resultados`),
    reporte: (id, opciones) => c.post(`${E(id)}/reporte`, opciones),
    auditoria: (id, limite = 100) => c.get(`${E(id)}/auditoria?limite=${q(limite)}`),

    // Público
    eleccionesPublicas: () => c.get('/api/publico/elecciones'),
    eleccionPublica: (id) => c.get(`/api/publico/elecciones/${q(id)}`),
    resultadosPublicos: (id) => c.get(`/api/publico/elecciones/${q(id)}/resultados`),
    verificarComprobante: (codigo) => c.get(`/api/comprobantes/${q(codigo)}`),
    buzonSimulado: (telefono) => c.get(`/api/sms-simulado?telefono=${q(telefono)}`),
  };
}
