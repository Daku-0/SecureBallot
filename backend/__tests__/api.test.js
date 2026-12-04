/**
 * Pruebas de la API contra el servidor real (SQLite en archivo temporal):
 * ciclo de vida completo de una elección, permisos por elección, bloqueo de
 * modificaciones, votación, escrutinio, publicación, auditoría y persistencia.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { crearApp } = require('../app');
const { abrirBaseDatos } = require('../bd/conexion');

process.env.SB_ADMIN_CLAVE = 'ClaveInicial2026';
const CLAVE = 'ClaveSegura2026';

let dir; let rutaBd; let app; let puerto;

async function levantar() {
  app = crearApp({ bd: abrirBaseDatos(rutaBd) });
  await new Promise((r) => app.servidor.listen(0, '127.0.0.1', r));
  puerto = app.servidor.address().port;
}
async function detener() {
  await new Promise((r) => app.servidor.close(r));
  app.ctx.bd.close();
}

/** Cliente con su propia cookie de sesión y token anti-CSRF. */
function cliente() {
  const c = { cookie: null, csrf: null };
  c.pedir = (metodo, ruta, cuerpo) => new Promise((resolver, rechazar) => {
    const datos = cuerpo === undefined ? undefined : JSON.stringify(cuerpo);
    const cab = { ...(datos ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(datos) } : {}) };
    if (c.cookie) cab.Cookie = c.cookie;
    if (c.csrf && metodo !== 'GET') cab['X-CSRF-Token'] = c.csrf;
    const req = http.request({ host: '127.0.0.1', port: puerto, path: ruta, method: metodo, headers: cab }, (res) => {
      const partes = [];
      res.on('data', (p) => partes.push(p));
      res.on('end', () => {
        const texto = Buffer.concat(partes).toString('utf8');
        let json = null; try { json = JSON.parse(texto); } catch { /* sin JSON */ }
        const sc = res.headers['set-cookie']?.[0];
        if (sc) c.cookie = sc.startsWith('sb_sesion=;') ? null : sc.split(';')[0];
        resolver({ status: res.statusCode, json, datos: json?.datos, texto });
      });
    });
    req.on('error', rechazar);
    if (datos) req.write(datos);
    req.end();
  });
  ['get', 'post', 'put', 'delete'].forEach((m) => { c[m] = (ruta, cuerpo) => c.pedir(m.toUpperCase(), ruta, cuerpo); });
  c.entrar = async (usuario, contrasena) => {
    const r = await c.post('/api/sesion', { usuario, contrasena });
    c.csrf = r.datos?.csrf ?? null;
    return r;
  };
  return c;
}

const hace = (min) => new Date(Date.now() - min * 60000).toISOString();
const dentro = (min) => new Date(Date.now() + min * 60000).toISOString();

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-api-'));
  rutaBd = path.join(dir, 'prueba.db');
  await levantar();
});
afterAll(async () => {
  await detener();
  fs.rmSync(dir, { recursive: true, force: true });
});

// Estado compartido del recorrido (las pruebas van en orden)
const admin = cliente(); const jurA = cliente(); const jurB = cliente(); const aud = cliente(); const anon = cliente();
let E; let mesaA; let mesaB; let urna; let opAna; let opLuis; let ids = {};

describe('1. Plataforma y cuentas', () => {
  test('el administrador inicial debe cambiar su contraseña temporal antes de operar', async () => {
    expect((await admin.entrar('admin', CLAVE)).status).toBe(401);
    const r = await admin.entrar('admin', 'ClaveInicial2026');
    expect(r.status).toBe(200);
    expect(r.datos).toMatchObject({ autenticado: true, adminPlataforma: true, debeCambiarContrasena: true });
    expect((await admin.get('/api/elecciones')).json.codigo).toBe('CAMBIO_CONTRASENA_REQUERIDO');
    expect((await admin.post('/api/sesion/contrasena', { actual: 'ClaveInicial2026', nueva: 'corta' })).json.codigo).toBe('CONTRASENA_DEBIL');
    expect((await admin.post('/api/sesion/contrasena', { actual: 'ClaveInicial2026', nueva: CLAVE })).status).toBe(200);
    expect((await admin.get('/api/elecciones')).status).toBe(200);
  });

  test('crea cuentas de operadores; las credenciales no son fijas', async () => {
    for (const [usuario, nombre] of [['ana.jurado', 'Ana Jurado'], ['beto.jurado', 'Beto Jurado'], ['carla.auditora', 'Carla Auditora']]) {
      const r = await admin.post('/api/operadores', { usuario, nombre, contrasena: 'Temporal2026x' });
      expect(r.status).toBe(201);
      ids[usuario] = r.datos.id;
    }
    expect((await admin.post('/api/operadores', { usuario: 'ana.jurado', nombre: 'Otra', contrasena: 'Temporal2026x' })).json.codigo).toBe('USUARIO_DUPLICADO');
    for (const [c, u] of [[jurA, 'ana.jurado'], [jurB, 'beto.jurado'], [aud, 'carla.auditora']]) {
      await c.entrar(u, 'Temporal2026x');
      expect((await c.post('/api/sesion/contrasena', { actual: 'Temporal2026x', nueva: CLAVE })).status).toBe(200);
    }
    // Un operador sin rol de plataforma no administra cuentas ni crea elecciones
    expect((await jurA.get('/api/operadores')).status).toBe(403);
    expect((await jurA.post('/api/elecciones', { nombre: 'X', tipo: 'OTRA', modalidad: 'VIRTUAL' })).status).toBe(403);
  });
});

describe('2. Configuración de una elección desde cero', () => {
  test('crea la elección (mixta) en borrador con su urna virtual', async () => {
    const r = await admin.post('/api/elecciones', {
      nombre: 'Consejo Estudiantil 2026', descripcion: 'Representante estudiantil', tipo: 'ESTUDIANTIL', modalidad: 'MIXTA',
      fechaInscripcion: hace(300), fechaPreparacion: hace(200), fechaApertura: hace(5), fechaCierre: dentro(240),
      reglas: { votoEnBlanco: true, otpMinutos: 5 },
    });
    expect(r.status).toBe(201);
    E = `/api/elecciones/${r.datos.id}`;
    const d = (await admin.get(E)).datos;
    expect(d).toMatchObject({ estado: 'BORRADOR', modalidad: 'MIXTA', totales: { urnaVirtual: true } });
    expect(d.revision.lista).toBe(false);
  });

  test('estructura libre: universidad → sede → edificio → mesas', async () => {
    const u = (await admin.post(`${E}/nodos`, { nombre: 'Universidad del Norte', nivel: 'Universidad' })).datos.id;
    const s = (await admin.post(`${E}/nodos`, { padreId: u, nombre: 'Sede Centro', nivel: 'Sede' })).datos.id;
    const ed = (await admin.post(`${E}/nodos`, { padreId: s, nombre: 'Edificio A', nivel: 'Edificio', esPuesto: true })).datos.id;
    expect((await admin.post(`${E}/nodos`, { padreId: s, nombre: 'Edificio A', nivel: 'Edificio' })).json.codigo).toBe('NOMBRE_DUPLICADO');
    const r = await admin.post(`${E}/mesas`, { nodoId: ed, cantidad: 2, prefijo: 'Mesa', desde: 1 });
    expect(r.status).toBe(201);
    [mesaA, mesaB] = r.datos.ids;
    const mesas = (await admin.get(`${E}/mesas`)).datos.mesas;
    urna = mesas.find((m) => m.virtual).id;
    expect(mesas.find((m) => m.id === mesaA).rutaTexto).toBe('Universidad del Norte > Sede Centro > Edificio A > Mesa 1');
    const arbol = (await admin.get(`${E}/estructura`)).datos;
    expect(arbol.hijos.map((h) => h.nombre)).toEqual(expect.arrayContaining(['Universidad del Norte', 'Urna virtual']));
  });

  test('candidatos: registro, edición, retiro y orden', async () => {
    opAna = (await admin.post(`${E}/candidatos`, { nombre: 'Ana Pérez', lista: 'Lista Verde', descripcion: 'Bienestar' })).datos.id;
    opLuis = (await admin.post(`${E}/candidatos`, { nombre: 'Luis Gómez', lista: 'Lista Azul' })).datos.id;
    const temporal = (await admin.post(`${E}/candidatos`, { nombre: 'Temporal' })).datos.id;
    expect((await admin.put(`${E}/candidatos/${opLuis}`, { descripcion: 'Deportes' })).status).toBe(200);
    expect((await admin.post(`${E}/candidatos/${temporal}/estado`, { estado: 'RETIRADA' })).status).toBe(200);
    expect((await admin.post(`${E}/candidatos-orden`, { ids: [opLuis, opAna] })).status).toBe(200);
    const lista = (await admin.get(`${E}/candidatos`)).datos.candidatos;
    expect(lista.filter((c) => c.estado === 'ACTIVA').map((c) => c.nombre)).toEqual(['Luis Gómez', 'Ana Pérez']);
  });

  test('padrón: importación con vista previa que detecta errores antes de guardar', async () => {
    const filas = [
      { documento: '1001', nombre: 'María Rojas', telefono: '+573001110001', mesa: 'Universidad del Norte > Sede Centro > Edificio A > Mesa 1' },
      { documento: '1002', nombre: 'Pedro Díaz', telefono: '+573001110002', mesa: 'Mesa 2' },
      { documento: '1003', nombre: 'Laura Peña', telefono: '+573001110003' },
      { documento: '1004', nombre: 'Juan Ruiz', telefono: '+573001110004' },
      { documento: '1001', nombre: 'Duplicada', telefono: '' },
      { documento: '1005', nombre: 'Tel Malo', telefono: '3001' },
      { documento: '1006', nombre: 'Mesa Mala', mesa: 'Mesa 99' },
      { documento: '!!', nombre: 'X' },
    ];
    const previa = await admin.post(`${E}/votantes-importar`, { filas });
    expect(previa.datos).toMatchObject({ total: 8, nuevos: 4, errores: 4, confirmada: false });
    expect(previa.datos.filasConError.map((f) => f.fila)).toEqual([5, 6, 7, 8]);
    expect((await admin.get(`${E}/votantes`)).datos.total).toBe(0); // nada guardado todavía
    expect((await admin.post(`${E}/votantes-importar`, { filas, confirmar: true })).json.codigo).toBe('IMPORTACION_CON_ERRORES');
    const conf = await admin.post(`${E}/votantes-importar`, { filas, confirmar: true, omitirErrores: true });
    expect(conf.datos.confirmada).toBe(true);
    const padron = (await admin.get(`${E}/votantes`)).datos;
    expect(padron.total).toBe(4);
    expect(padron.votantes.find((v) => v.documento === '1002').mesa).toBe('Mesa 2');
    expect((await admin.post(`${E}/votantes`, { documento: '1005', nombre: 'Sofía Mora', telefono: '+573001110005' })).status).toBe(201);
    expect((await admin.post(`${E}/votantes`, { documento: '1005', nombre: 'Repetida' })).json.codigo).toBe('VOTANTE_DUPLICADO');
  });

  test('personal por elección: jurados por mesa y auditor independiente', async () => {
    expect((await admin.post(`${E}/personal`, { operadorId: ids['ana.jurado'], rol: 'JURADO', mesaId: mesaA })).status).toBe(201);
    expect((await admin.post(`${E}/personal`, { operadorId: ids['beto.jurado'], rol: 'JURADO', mesaId: mesaB })).status).toBe(201);
    expect((await admin.post(`${E}/personal`, { operadorId: ids['carla.auditora'], rol: 'AUDITOR' })).status).toBe(201);
    expect((await admin.post(`${E}/personal`, { operadorId: ids['carla.auditora'], rol: 'JURADO', mesaId: mesaA })).json.codigo).toBe('CONFLICTO_DE_ROLES');
    expect((await admin.post(`${E}/personal`, { operadorId: ids['ana.jurado'], rol: 'JURADO', mesaId: urna })).json.codigo).toBe('ASIGNACION_INVALIDA');
    // El jurado ve la elección con SUS mesas y sin permisos de configuración
    const d = (await jurA.get(E)).datos;
    expect(d.misRoles).toEqual(['JURADO']);
    expect(d.misMesas.map((m) => m.id)).toEqual([mesaA]);
    expect(d.accionesPermitidas).not.toContain('editarPadron');
    expect((await jurA.get(`${E}/votantes`)).status).toBe(403);
  });

  test('revisión: queda lista; una edición en CONFIGURADA la devuelve a BORRADOR', async () => {
    const d = (await admin.get(E)).datos;
    expect(d.revision).toMatchObject({ lista: true, errores: [] });
    expect((await admin.post(`${E}/configurar`)).status).toBe(200);
    expect((await admin.get(E)).datos.estado).toBe('CONFIGURADA');
    await admin.put(E, { descripcion: 'Representante estudiantil 2026' });
    expect((await admin.get(E)).datos.estado).toBe('BORRADOR');
    expect((await admin.post(`${E}/configurar`)).status).toBe(200);
  });

  test('iniciar congela la configuración', async () => {
    expect((await jurA.post(`${E}/iniciar`)).status).toBe(403);
    expect((await admin.post(`${E}/iniciar`)).status).toBe(200);
    expect((await admin.get(E)).datos.estado).toBe('EN_CURSO');
  });
});

describe('3. Integridad: lo sensible queda bloqueado', () => {
  test('la API rechaza cambios de candidatos, reglas, estructura y padrón', async () => {
    expect((await admin.put(`${E}/candidatos/${opAna}`, { nombre: 'Otra' })).status).toBe(403);
    expect((await admin.put(E, { reglas: { votoEnBlanco: false } })).status).toBe(403);
    expect((await admin.delete(`${E}/mesas/${mesaB}`)).status).toBe(403);
    expect((await admin.post(`${E}/votantes`, { documento: '2000', nombre: 'Tarde' })).status).toBe(403);
  });

  test('la BASE también lo rechaza (triggers), aunque alguien salte la API', () => {
    const bd = app.ctx.bd;
    const id = Number(E.split('/').pop());
    expect(() => bd.prepare('UPDATE opciones SET nombre = ? WHERE id = ?').run('X', opAna)).toThrow(/ELECCION_BLOQUEADA/);
    expect(() => bd.prepare('DELETE FROM mesas WHERE id = ?').run(mesaB)).toThrow(/ELECCION_BLOQUEADA/);
    expect(() => bd.prepare("UPDATE elecciones SET estado = 'BORRADOR' WHERE id = ?").run(id)).toThrow(/TRANSICION_NO_PERMITIDA/);
    expect(() => bd.prepare('UPDATE elecciones SET reglas = ? WHERE id = ?').run('{}', id)).toThrow(/ELECCION_BLOQUEADA/);
    expect(() => bd.prepare('DELETE FROM auditoria').run()).toThrow(/AUDITORIA_INMUTABLE/);
    expect(() => bd.prepare("UPDATE auditoria SET evento = 'x'").run()).toThrow(/AUDITORIA_INMUTABLE/);
  });

  test('excepción definida: retirar un jurado exige justificación y queda en el historial', async () => {
    const extra = (await admin.post('/api/operadores', { usuario: 'dora.suplente', nombre: 'Dora Suplente', contrasena: 'Temporal2026x' })).datos.id;
    expect((await admin.post(`${E}/personal`, { operadorId: extra, rol: 'JURADO', mesaId: mesaB })).json.codigo).toBe('JUSTIFICACION_INVALIDA');
    expect((await admin.post(`${E}/personal`, { operadorId: extra, rol: 'JURADO', mesaId: mesaB, justificacion: 'Refuerzo por alta afluencia' })).status).toBe(201);
    const vigentes = (await admin.get(`${E}/personal`)).datos.asignaciones;
    const dora = vigentes.find((a) => a.usuario === 'dora.suplente');
    expect((await admin.post(`${E}/personal/${dora.id}/retirar`, {})).json.codigo).toBe('JUSTIFICACION_INVALIDA');
    expect((await admin.post(`${E}/personal/${dora.id}/retirar`, { justificacion: 'Terminó el refuerzo de la tarde' })).status).toBe(200);
    const historial = (await admin.get(`${E}/personal?historial=1`)).datos.asignaciones;
    expect(historial.find((a) => a.id === dora.id)).toMatchObject({ vigente: false, retiradaPor: 'admin', motivo: 'Terminó el refuerzo de la tarde' });
  });
});

describe('4. Votación', () => {
  const votoPresencial = (c, documento, opcion, mesaId) => c.post(`${E}/votos`, { canal: 'presencial', documento, opcion: String(opcion), mesaId });

  test('presencial: el jurado habilita votos solo en su mesa', async () => {
    const t = (await anon.get(`${E}/tarjeton?mesa=${mesaA}`)).datos;
    expect(t.opciones.map((o) => o.nombre)).toEqual(['Luis Gómez', 'Ana Pérez']);
    expect(t.votoBlanco).toBe('VOTO_BLANCO');
    const r = await votoPresencial(jurA, '1001', opAna, mesaA);
    expect(r.status).toBe(201);
    expect(r.datos.comprobante).toMatch(/^[A-Z0-9]{4}(-[A-Z0-9]{1,4})+$/);
    expect(r.texto).not.toContain('Ana');
    expect((await votoPresencial(jurA, '1002', opAna, mesaB)).json.codigo).toBe('MESA_NO_ASIGNADA');
    expect((await votoPresencial(anon, '1002', opAna, mesaA)).status).toBe(403);
    expect((await votoPresencial(jurB, '1002', 'VOTO_BLANCO', mesaB)).status).toBe(201);
    expect((await votoPresencial(jurA, '9999', opAna, mesaA)).json.mensaje).toBe('El documento no esta habilitado en el padron');
  });

  test('virtual: el código viaja por el SMS simulado, vence y es de un solo uso', async () => {
    const r = await anon.post(`${E}/otp`, { documento: '1003' });
    expect(r.status).toBe(200);
    expect(r.texto).not.toMatch(/\d{6}/); // el código NO viaja en la respuesta
    const otraR = await anon.post(`${E}/otp`, { documento: '777777' }); // inexistente: misma respuesta
    expect(otraR.json.mensaje).toBe(r.json.mensaje);
    const buzon = (await anon.get('/api/sms-simulado?telefono=%2B573001110003')).datos.mensajes;
    const codigo = buzon[0].texto.match(/(\d{6})/)[1];
    const voto = (otp) => anon.post(`${E}/votos`, { canal: 'virtual', documento: '1003', opcion: String(opLuis), otp, dispositivoId: 'dispositivo-prueba-1' });
    expect((await voto('000000')).json.mensaje).toBe('Autenticacion fallida (otp)');
    const ok = await voto(codigo);
    expect(ok.status).toBe(201);
    expect((await voto(codigo)).status).toBe(422);
  });

  test('un voto por persona aunque cambie de canal', async () => {
    await anon.post(`${E}/otp`, { documento: '1001' }); // ya votó: no se emite código
    expect((await anon.get('/api/sms-simulado?telefono=%2B573001110001')).datos.mensajes).toHaveLength(0);
    expect((await votoPresencial(jurA, '1003', opAna, mesaA)).json.mensaje).toBe('El votante ya emitio su voto');
  });

  test('excepción: inhabilitar a quien no ha votado (con justificación), nunca a quien votó', async () => {
    const padron = (await admin.get(`${E}/votantes?q=100`)).datos.votantes;
    const juan = padron.find((v) => v.documento === '1004');
    const maria = padron.find((v) => v.documento === '1001');
    expect(maria.participacion).toMatchObject({ voto: true, canal: 'PRESENCIAL', mesa: 'Mesa 1' });
    expect((await admin.post(`${E}/votantes/${maria.id}/inhabilitar`, { justificacion: 'Prueba de excepción' })).json.codigo).toBe('YA_VOTO');
    expect((await admin.post(`${E}/votantes/${juan.id}/inhabilitar`, { justificacion: 'Retiro académico confirmado' })).status).toBe(200);
    expect((await votoPresencial(jurA, '1004', opAna, mesaA)).status).toBe(422);
  });

  test('participación sin sentido del voto; resultados ocultos durante la jornada', async () => {
    const p = (await aud.get(`${E}/participacion`)).datos;
    expect(p).toMatchObject({ habilitados: 4, votaron: 3 });
    expect((await aud.get(`${E}/resultados`)).json.codigo).toBe('RESULTADOS_NO_DISPONIBLES');
    expect((await anon.get(`/api/publico/elecciones/${E.split('/').pop()}/resultados`)).status).toBe(403);
  });
});

describe('5. Cierre, escrutinio, publicación y archivo', () => {
  test('los jurados cierran sus mesas; con la última, la elección se cierra sola', async () => {
    expect((await jurA.post(`${E}/mesas/${mesaB}/cerrar`)).json.codigo).toBe('MESA_NO_ASIGNADA');
    expect((await jurA.post(`${E}/mesas/${urna}/cerrar`)).json.codigo).toBe('MESA_NO_ASIGNADA');
    expect((await jurA.post(`${E}/mesas/${mesaA}/cerrar`)).status).toBe(200);
    expect((await jurA.post(`${E}/votos`, { canal: 'presencial', documento: '1005', opcion: String(opAna), mesaId: mesaA })).status).not.toBe(201);
    expect((await jurB.post(`${E}/mesas/${mesaB}/cerrar`)).status).toBe(200);
    expect((await admin.post(`${E}/mesas/${urna}/cerrar`)).status).toBe(200);
    expect((await admin.get(E)).datos.estado).toBe('CERRADA');
  });

  test('el auditor realiza el escrutinio: actas por mesa que cuadran y foto inmutable', async () => {
    expect((await jurA.post(`${E}/escrutinio`)).status).toBe(403);
    const r = await aud.post(`${E}/escrutinio`);
    expect(r.status).toBe(200);
    expect(r.datos.consistente).toBe(true);
    const res = (await aud.get(`${E}/resultados`)).datos;
    expect(res).toMatchObject({ provisional: true, totalVotos: 3, participacion: 3, ganador: 'EMPATE' });
    expect(Object.fromEntries(res.opciones.map((o) => [o.nombre, o.votos]))).toEqual({ 'Ana Pérez': 1, 'Luis Gómez': 1, 'Voto en blanco': 1 });
    expect(res.actas.every((a) => a.cuadra)).toBe(true);
    expect(res.porUnidad.find((u) => u.nombre === 'Edificio A').votos).toBe(2);
    expect(() => app.ctx.bd.prepare("UPDATE elecciones SET escrutinio = '{}' WHERE id = ?").run(Number(E.split('/').pop()))).toThrow(/ESCRUTINIO_INMUTABLE/);
    const rep = await aud.post(`${E}/reporte`, { encabezado: true, firmante: 'Carla Auditora' });
    expect(rep.datos.texto).toContain('RESULTADO PROVISIONAL');
  });

  test('el administrador publica; los resultados pasan a ser públicos', async () => {
    expect((await aud.post(`${E}/publicar`)).status).toBe(403);
    const r = await admin.post(`${E}/publicar`, { telefonoAviso: '+573009990000' });
    expect(r.status).toBe(200);
    expect((await anon.get('/api/sms-simulado?telefono=%2B573009990000')).datos.mensajes[0].texto).toContain('Total de votos: 3');
    const pub = (await anon.get(`/api/publico/elecciones/${E.split('/').pop()}/resultados`)).datos;
    expect(pub).toMatchObject({ estado: 'PUBLICADA', totalVotos: 3 });
    expect(pub.actas).toBeUndefined();
  });

  test('archivar exige justificación', async () => {
    expect((await admin.post(`${E}/archivar`, {})).json.codigo).toBe('JUSTIFICACION_INVALIDA');
    expect((await admin.post(`${E}/archivar`, { justificacion: 'Proceso concluido y publicado' })).status).toBe(200);
  });

  test('auditoría íntegra, con quién, cuándo y qué', async () => {
    const a = (await aud.get(`${E}/auditoria?limite=500`)).datos;
    expect(a.integra).toBe(true);
    const eventos = a.entradas.map((e) => e.mensaje);
    for (const ev of ['Eleccion creada', 'Candidato registrado', 'Padron importado', 'Personal asignado', 'Eleccion iniciada', 'Voto registrado', 'Mesa cerrada', 'Escrutinio realizado', 'Resultados publicados', 'Eleccion archivada']) {
      expect(eventos).toContain(ev);
    }
    const iniciada = a.entradas.find((e) => e.mensaje === 'Eleccion iniciada');
    expect(iniciada.actor).toBe('admin');
    // Ningún evento de voto relaciona el comprobante ni la identidad con la opción
    for (const e of a.entradas.filter((x) => x.mensaje === 'Voto registrado')) expect(Object.keys(e.contexto).sort()).toEqual(['canal', 'mesa']);
    expect(JSON.stringify(a.entradas)).not.toMatch(/"documento":"100\d"/);
  });
});

describe('6. Persistencia, duplicado y cancelación', () => {
  test('tras reiniciar el servidor se conservan elecciones, votos, auditoría y sesiones', async () => {
    await detener();
    await levantar();
    const d = (await admin.get(E)).datos; // la misma cookie sigue valiendo
    expect(d).toMatchObject({ estado: 'ARCHIVADA', totales: { participacion: 3 } });
    expect((await aud.get(`${E}/auditoria`)).datos.integra).toBe(true);
    expect((await aud.get(`${E}/resultados`)).datos.totalVotos).toBe(3);
  });

  test('duplicar (Builder + Prototype) crea un borrador con estructura y candidatos, sin padrón ni personal', async () => {
    const r = await admin.post(`${E}/duplicar`);
    expect(r.status).toBe(201);
    const N = `/api/elecciones/${r.datos.id}`;
    const d = (await admin.get(N)).datos;
    expect(d).toMatchObject({ estado: 'BORRADOR', nombre: 'Copia de Consejo Estudiantil 2026', totales: { mesasPresenciales: 2, opciones: 2, votantes: 0, urnaVirtual: true } });
    expect((await admin.get(`${N}/mesas`)).datos.mesas.find((m) => !m.virtual).rutaTexto).toMatch(/^Universidad del Norte > Sede Centro > Edificio A > Mesa/);
    expect((await admin.get(`${N}/personal`)).datos.asignaciones).toHaveLength(0);
    expect((await admin.post(`${N}/cancelar`, { justificacion: 'Era solo una prueba de duplicado' })).status).toBe(200);
    expect((await admin.get(N)).datos.estado).toBe('CANCELADA');
  });

  test('las cabeceras de identidad del cliente se rechazan y sin sesión no hay acceso', async () => {
    const r = await new Promise((res) => http.get({ host: '127.0.0.1', port: puerto, path: '/api/elecciones', headers: { 'x-rol': 'ADMIN_ELECTORAL' } }, (x) => res(x.statusCode)));
    expect(r).toBe(400);
    expect((await anon.get('/api/elecciones')).json.codigo).toBe('SESION_REQUERIDA');
    expect((await admin.post(`${E}/duplicar`, undefined)).status).toBe(201); // con CSRF
    const sinCsrf = cliente(); sinCsrf.cookie = admin.cookie;
    expect((await sinCsrf.post(`${E}/duplicar`)).json.codigo).toBe('CSRF_INVALIDO');
  });
});
