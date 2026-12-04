/**
 * Patrón Observer: publicador de eventos de la elección (backend/eventos/publicador-eventos.js)
 * y observadores concretos (backend/eventos/observadores.js).
 */
process.env.SB_ADMIN_CLAVE = 'ClaveInicial2026';
const { abrirBaseDatos } = require('../bd/conexion');
const { crearServicios } = require('../app');
const { Auditoria } = require('../auditoria');
const { EVENTOS, ObservadorEleccion, PublicadorEventosEleccion, crearEvento } = require('../eventos/publicador-eventos');
const { InvalidadorRevision, CierreAutomaticoEleccion } = require('../eventos/observadores');

const ELECCION = { id: 7, estado: 'BORRADOR' };
const enTransaccion = { enTransaccion: () => true };

/** Observador de prueba que anota lo que recibe. */
class Registrador extends ObservadorEleccion {
  constructor(nombre, registro, { falla = false } = {}) { super(); Object.assign(this, { nombre, registro, falla }); }
  actualizar(evento) {
    this.registro.push(`${this.nombre}:${evento.tipo}`);
    if (this.falla) throw new Error(`falla de ${this.nombre}`);
  }
}

describe('Publicador (Subject) aislado', () => {
  test('notifica a los suscritos al tipo del evento y solo a ellos, con el evento inmutable', () => {
    const p = new PublicadorEventosEleccion(enTransaccion);
    const registro = []; const recibidos = [];
    p.suscribir(EVENTOS.MESA_CERRADA, new Registrador('A', registro));
    p.suscribir(EVENTOS.CONFIGURACION_MODIFICADA, { actualizar: (e) => recibidos.push(e) });
    const evento = crearEvento(EVENTOS.CONFIGURACION_MODIFICADA, ELECCION, { origen: 'candidatos' });
    p.notificar(evento);
    expect(registro).toEqual([]);
    expect(recibidos).toEqual([evento]);
    expect(recibidos[0]).toMatchObject({ tipo: 'CONFIGURACION_MODIFICADA', eleccion: ELECCION, datos: { origen: 'candidatos' } });
    expect(Object.isFrozen(evento) && Object.isFrozen(evento.datos)).toBe(true);
  });

  test('orden de ejecución: el orden de suscripción', () => {
    const p = new PublicadorEventosEleccion(enTransaccion);
    const registro = [];
    for (const n of ['primero', 'segundo', 'tercero']) p.suscribir(EVENTOS.MESA_CERRADA, new Registrador(n, registro));
    p.notificar(crearEvento(EVENTOS.MESA_CERRADA, ELECCION));
    expect(registro).toEqual(['primero:MESA_CERRADA', 'segundo:MESA_CERRADA', 'tercero:MESA_CERRADA']);
  });

  test('no admite suscripciones duplicadas y permite desuscribirse', () => {
    const p = new PublicadorEventosEleccion(enTransaccion);
    const registro = [];
    const o = new Registrador('A', registro);
    const quitar = p.suscribir(EVENTOS.MESA_CERRADA, o);
    expect(() => p.suscribir(EVENTOS.MESA_CERRADA, o)).toThrow(/ya está suscrito/);
    expect(p.observadores(EVENTOS.MESA_CERRADA)).toEqual([o]);
    quitar();
    p.notificar(crearEvento(EVENTOS.MESA_CERRADA, ELECCION));
    expect(registro).toEqual([]);
    expect(p.observadores(EVENTOS.MESA_CERRADA)).toEqual([]);
  });

  test('rechaza eventos desconocidos, observadores sin actualizar() y eventos no creados con crearEvento()', () => {
    const p = new PublicadorEventosEleccion(enTransaccion);
    expect(() => crearEvento('VOTO_MODIFICADO', ELECCION)).toThrow(/desconocido/);
    expect(() => crearEvento(EVENTOS.MESA_CERRADA, {})).toThrow(/requiere la elección/);
    expect(() => p.suscribir('OTRO', new Registrador('A', []))).toThrow(/desconocido/);
    expect(() => p.suscribir(EVENTOS.MESA_CERRADA, {})).toThrow(/actualizar/);
    expect(() => p.notificar({ tipo: EVENTOS.MESA_CERRADA, eleccion: ELECCION })).toThrow(/crearEvento/);
    expect(() => new ObservadorEleccion().actualizar()).toThrow(/debe implementarse/);
    expect(() => new PublicadorEventosEleccion({})).toThrow(/conexión/);
  });

  test('solo se publica dentro de la transacción de la operación', () => {
    const p = new PublicadorEventosEleccion({ enTransaccion: () => false });
    const registro = [];
    p.suscribir(EVENTOS.MESA_CERRADA, new Registrador('A', registro));
    expect(() => p.notificar(crearEvento(EVENTOS.MESA_CERRADA, ELECCION))).toThrow(/dentro de la transacción/);
    expect(registro).toEqual([]);
  });

  test('si un observador falla, los siguientes no se ejecutan y el error llega a la operación', () => {
    const p = new PublicadorEventosEleccion(enTransaccion);
    const registro = [];
    p.suscribir(EVENTOS.MESA_CERRADA, new Registrador('A', registro));
    p.suscribir(EVENTOS.MESA_CERRADA, new Registrador('B', registro, { falla: true }));
    p.suscribir(EVENTOS.MESA_CERRADA, new Registrador('C', registro));
    expect(() => p.notificar(crearEvento(EVENTOS.MESA_CERRADA, ELECCION))).toThrow('falla de B');
    expect(registro).toEqual(['A:MESA_CERRADA', 'B:MESA_CERRADA']);
  });

  test('limita la reentrada: un observador que vuelve a publicar no genera una cadena infinita', () => {
    const p = new PublicadorEventosEleccion(enTransaccion);
    let llamadas = 0;
    const reentrante = { actualizar: (e) => { llamadas += 1; p.notificar(crearEvento(EVENTOS.MESA_CERRADA, e.eleccion)); } };
    p.suscribir(EVENTOS.MESA_CERRADA, reentrante);
    expect(() => p.notificar(crearEvento(EVENTOS.MESA_CERRADA, ELECCION))).toThrow(/encadenados/);
    expect(llamadas).toBe(3);
    // El contador se restablece: el MISMO publicador sigue funcionando después del error
    p.desuscribir(EVENTOS.MESA_CERRADA, reentrante);
    const registro = [];
    p.suscribir(EVENTOS.MESA_CERRADA, new Registrador('A', registro));
    p.notificar(crearEvento(EVENTOS.MESA_CERRADA, ELECCION));
    expect(registro).toEqual(['A:MESA_CERRADA']);
  });
});

describe('Observadores de la plataforma contra la base real', () => {
  let bd; let s; let id; let mesaPresencial; let urna; let candidato;
  const admin = { operadorId: 1, usuario: 'admin', adminPlataforma: true };
  const fila = () => bd.prepare('SELECT * FROM elecciones WHERE id = ?').get(id);
  const enE = (fn) => Auditoria.conContexto({ eleccionId: id, actor: 'admin' }, fn);
  const eventosAuditados = () => s.auditoria.listar(id, { limite: 500 }).map((e) => e.mensaje).reverse();

  beforeEach(() => {
    bd = abrirBaseDatos(':memory:');
    s = crearServicios(bd);
    s.operadores.asegurarAdministradorInicial();
    id = s.elecciones.crear({
      nombre: 'Prueba Observer', tipo: 'OTRA', modalidad: 'MIXTA',
      fechaApertura: new Date(Date.now() - 60000).toISOString(), fechaCierre: new Date(Date.now() + 3600000).toISOString(),
    }, admin);
    enE(() => {
      [mesaPresencial] = s.estructura.crearMesas(id, { cantidad: 1 }, admin);
      urna = s.estructura.mesas(id).find((m) => m.virtual).id;
      candidato = s.candidatos.crear(id, { nombre: 'Opción A' }, admin);
      s.votantes.crear(id, { documento: '3001', nombre: 'Votante Uno', telefono: '+573003330001' }, admin);
      const jurado = s.operadores.crear({ usuario: 'jurado.obs', nombre: 'Jurado Observer', contrasena: 'Temporal2026x' });
      s.personal.asignar(id, { operadorId: jurado.id, rol: 'JURADO', mesaId: mesaPresencial }, admin);
    });
  });
  afterEach(() => bd.close());

  test('cableado: cada evento tiene exactamente un observador de la plataforma, sin duplicados', () => {
    const conf = s.eventos.observadores(EVENTOS.CONFIGURACION_MODIFICADA);
    const cierre = s.eventos.observadores(EVENTOS.MESA_CERRADA);
    expect(conf).toHaveLength(1);
    expect(conf[0]).toBeInstanceOf(InvalidadorRevision);
    expect(cierre).toHaveLength(1);
    expect(cierre[0]).toBeInstanceOf(CierreAutomaticoEleccion);
  });

  test('CONFIGURACION_MODIFICADA: una edición en CONFIGURADA la devuelve a BORRADOR, después de auditar la edición', () => {
    enE(() => s.elecciones.marcarConfigurada(id, admin));
    expect(fila().estado).toBe('CONFIGURADA');
    enE(() => s.candidatos.editar(id, candidato, { descripcion: 'Nueva propuesta' }, admin));
    expect(fila().estado).toBe('BORRADOR');
    const eventos = eventosAuditados();
    expect(eventos.slice(-2)).toEqual(['Candidato modificado', 'Eleccion vuelve a borrador']);
    // En BORRADOR la misma edición no cambia el estado
    enE(() => s.candidatos.editar(id, candidato, { descripcion: 'Otra propuesta' }, admin));
    expect(fila().estado).toBe('BORRADOR');
    expect(eventosAuditados().at(-1)).toBe('Candidato modificado');
  });

  test('las cuatro fuentes de configuración publican el evento (elección, estructura, candidatos, padrón)', () => {
    const origenes = [];
    s.eventos.suscribir(EVENTOS.CONFIGURACION_MODIFICADA, { actualizar: (e) => origenes.push(e.datos.origen) });
    enE(() => {
      s.elecciones.actualizar(id, { descripcion: 'Cambio' }, admin);
      s.estructura.crearMesas(id, { cantidad: 1, desde: 2 }, admin);
      s.candidatos.crear(id, { nombre: 'Opción B' }, admin);
      s.votantes.crear(id, { documento: '3002', nombre: 'Votante Dos', telefono: '+573003330002' }, admin);
    });
    expect(origenes).toEqual(['configuracion', 'estructura', 'candidatos', 'padron']);
  });

  test('MESA_CERRADA: la elección se cierra sola solo al cerrar la ÚLTIMA mesa', () => {
    enE(() => { s.elecciones.marcarConfigurada(id, admin); s.elecciones.iniciar(id, admin); });
    const recibidos = [];
    s.eventos.suscribir(EVENTOS.MESA_CERRADA, { actualizar: (e) => recibidos.push(e.datos.mesaId) });
    enE(() => s.votacion.cerrarMesa(id, mesaPresencial, admin));
    expect(fila().estado).toBe('EN_CURSO');
    enE(() => s.votacion.cerrarMesa(id, urna, admin));
    expect(fila().estado).toBe('CERRADA');
    expect(recibidos).toEqual([mesaPresencial, urna]);
    expect(eventosAuditados().slice(-3)).toEqual(['Mesa cerrada', 'Mesa cerrada', 'Eleccion cerrada']);
  });

  test('desacoplamiento: sin el observador, el servicio de votación ya no cierra la elección por su cuenta', () => {
    enE(() => { s.elecciones.marcarConfigurada(id, admin); s.elecciones.iniciar(id, admin); });
    const [cierre] = s.eventos.observadores(EVENTOS.MESA_CERRADA);
    s.eventos.desuscribir(EVENTOS.MESA_CERRADA, cierre);
    enE(() => { s.votacion.cerrarMesa(id, mesaPresencial, admin); s.votacion.cerrarMesa(id, urna, admin); });
    expect(fila().estado).toBe('EN_CURSO');
    // Al volver a suscribirse, la reacción vuelve con el siguiente cierre (aquí, del administrador)
    s.eventos.suscribir(EVENTOS.MESA_CERRADA, cierre);
    enE(() => s.elecciones.cerrar(id, admin)); // todas cerradas: el cierre manual sigue disponible
    expect(fila().estado).toBe('CERRADA');
  });

  test('un observador que falla revierte TODA la operación de configuración: nada queda a medias', () => {
    enE(() => s.elecciones.marcarConfigurada(id, admin));
    const antes = { auditoria: s.auditoria.verificar(id).total, candidatos: s.candidatos.listar(id).length };
    const quitar = s.eventos.suscribir(EVENTOS.CONFIGURACION_MODIFICADA, { actualizar: () => { throw new Error('observador caído'); } });
    expect(() => enE(() => s.candidatos.crear(id, { nombre: 'No debe quedar' }, admin))).toThrow('observador caído');
    expect(s.candidatos.listar(id)).toHaveLength(antes.candidatos);   // el candidato no se guardó
    expect(fila().estado).toBe('CONFIGURADA');                       // ni la vuelta a borrador
    expect(s.auditoria.verificar(id)).toEqual({ integra: true, total: antes.auditoria }); // ni su auditoría
    quitar();
  });

  test('un observador que falla al cerrar una mesa deja la mesa abierta y sin auditar el cierre', () => {
    enE(() => { s.elecciones.marcarConfigurada(id, admin); s.elecciones.iniciar(id, admin); });
    const antes = s.auditoria.verificar(id).total;
    s.eventos.suscribir(EVENTOS.MESA_CERRADA, { actualizar: () => { throw new Error('observador caído'); } });
    expect(() => enE(() => s.votacion.cerrarMesa(id, mesaPresencial, admin))).toThrow('observador caído');
    expect(bd.prepare('SELECT estado FROM mesas WHERE id = ?').get(mesaPresencial).estado).toBe('ABIERTA');
    expect(fila().estado).toBe('EN_CURSO');
    expect(s.auditoria.verificar(id)).toEqual({ integra: true, total: antes });
  });
});
