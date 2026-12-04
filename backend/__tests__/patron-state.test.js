/**
 * Patrón State: estados del ciclo de vida de la elección (backend/dominio/estados-eleccion.js)
 * y su contexto (backend/dominio/ciclo-vida-eleccion.js).
 */
process.env.SB_ADMIN_CLAVE = 'ClaveInicial2026';
const { abrirBaseDatos } = require('../bd/conexion');
const { crearServicios } = require('../app');
const { Auditoria } = require('../auditoria');
const { invalidarRevision } = require('../servicios/comun');
const {
  EstadoEleccion, EstadoBorrador, EstadoConfigurada, EstadoEnCurso, EstadoCerrada,
  EstadoEnEscrutinio, EstadoPublicada, EstadoArchivada, EstadoCancelada, estadoDe, ESTADOS,
} = require('../dominio/estados-eleccion');
const { CicloVidaEleccion } = require('../dominio/ciclo-vida-eleccion');
const { accionesPermitidas } = require('../dominio/permisos');

const OPERACIONES_DE_TRANSICION = ['configurar', 'volverABorrador', 'iniciar', 'cerrar', 'escrutar', 'publicar', 'cancelar', 'archivar'];

/**
 * Implementación ANTERIOR a State (condicionales sobre el texto del estado), copiada tal cual
 * de backend/dominio/permisos.js para demostrar que el comportamiento no cambió.
 */
function accionesAnteriores(eleccion, r) {
  const e = eleccion.estado;
  const editable = ['BORRADOR', 'CONFIGURADA'].includes(e);
  const a = [];
  const si = (cond, ...ops) => { if (cond) a.push(...ops); };
  si(r.admin && editable, 'editarConfiguracion', 'editarEstructura', 'editarCandidatos', 'editarPadron');
  si(r.admin && e !== 'ARCHIVADA', 'gestionarPersonal');
  si(r.admin && e === 'BORRADOR', 'marcarConfigurada');
  si(r.admin && e === 'CONFIGURADA', 'volverABorrador', 'iniciar');
  si(r.jurado && e === 'EN_CURSO', 'votarPresencial');
  si((r.admin || r.jurado) && e === 'EN_CURSO', 'cerrarMesa');
  si(r.admin && e === 'EN_CURSO', 'cerrarEleccion', 'inhabilitarVotante');
  si((r.admin || r.auditor) && e === 'CERRADA', 'iniciarEscrutinio');
  si((r.admin || r.auditor) && ['EN_ESCRUTINIO', 'PUBLICADA'].includes(e), 'consultarResultados', 'generarReporte');
  si((r.admin || r.auditor) && e === 'ARCHIVADA' && eleccion.escrutinio, 'consultarResultados', 'generarReporte');
  si(r.admin && e === 'EN_ESCRUTINIO', 'publicar');
  si(r.admin && e === 'PUBLICADA', 'notificarResultados');
  si(r.admin && ['BORRADOR', 'CONFIGURADA', 'EN_CURSO', 'CERRADA'].includes(e), 'cancelar');
  si(r.admin && ['PUBLICADA', 'CANCELADA'].includes(e), 'archivar');
  si(r.admin || r.auditor, 'consultarAuditoria', 'consultarParticipacion', 'consultarPadron');
  si(r.adminPlataforma, 'duplicar');
  return a;
}

// Todas las combinaciones de roles (2^4)
const ROLES = [];
for (let m = 0; m < 16; m++) {
  ROLES.push({ admin: Boolean(m & 1), auditor: Boolean(m & 2), jurado: Boolean(m & 4), adminPlataforma: Boolean(m & 8) });
}

describe('Estados concretos', () => {
  test('hay un estado concreto por cada estado del ciclo de vida, todos del tipo State', () => {
    expect(ESTADOS).toEqual(['BORRADOR', 'CONFIGURADA', 'EN_CURSO', 'CERRADA', 'EN_ESCRUTINIO', 'PUBLICADA', 'ARCHIVADA', 'CANCELADA']);
    const clases = [EstadoBorrador, EstadoConfigurada, EstadoEnCurso, EstadoCerrada, EstadoEnEscrutinio, EstadoPublicada, EstadoArchivada, EstadoCancelada];
    ESTADOS.forEach((clave, i) => {
      expect(estadoDe(clave)).toBeInstanceOf(clases[i]);
      expect(estadoDe(clave)).toBeInstanceOf(EstadoEleccion);
      expect(estadoDe(clave)).toBe(estadoDe(clave)); // sin datos propios: una instancia por estado
    });
    expect(() => estadoDe('INVENTADO')).toThrow(/desconocido/);
  });

  test('el grafo de transiciones de los estados coincide EXACTAMENTE con la tabla transiciones de la base', () => {
    const bd = abrirBaseDatos(':memory:');
    const deLaBase = bd.prepare('SELECT desde, hasta FROM transiciones').all().map((t) => `${t.desde}->${t.hasta}`).sort();
    const deLosEstados = ESTADOS.flatMap((clave) => Object.values(estadoDe(clave).transiciones()).map((h) => `${clave}->${h}`)).sort();
    expect(deLosEstados).toEqual(deLaBase);
    expect(deLosEstados).toHaveLength(12);
    bd.close();
  });

  test('transiciones permitidas: cada operación conduce al estado esperado', () => {
    const esperadas = {
      BORRADOR: { configurar: 'CONFIGURADA', cancelar: 'CANCELADA' },
      CONFIGURADA: { volverABorrador: 'BORRADOR', iniciar: 'EN_CURSO', cancelar: 'CANCELADA' },
      EN_CURSO: { cerrar: 'CERRADA', cancelar: 'CANCELADA' },
      CERRADA: { escrutar: 'EN_ESCRUTINIO', cancelar: 'CANCELADA' },
      EN_ESCRUTINIO: { publicar: 'PUBLICADA' },
      PUBLICADA: { archivar: 'ARCHIVADA' },
      CANCELADA: { archivar: 'ARCHIVADA' },
      ARCHIVADA: {},
    };
    for (const [clave, mapa] of Object.entries(esperadas)) {
      for (const [op, destino] of Object.entries(mapa)) expect(estadoDe(clave).siguiente(op)).toBe(estadoDe(destino));
    }
  });

  test('transiciones rechazadas: cualquier otra operación falla con TRANSICION_NO_PERMITIDA', () => {
    let rechazadas = 0;
    for (const clave of ESTADOS) {
      const estado = estadoDe(clave);
      for (const op of OPERACIONES_DE_TRANSICION.filter((o) => !estado.admite(o))) {
        expect(() => estado.siguiente(op)).toThrow(expect.objectContaining({ status: 409, codigo: 'TRANSICION_NO_PERMITIDA' }));
        rechazadas += 1;
      }
    }
    expect(rechazadas).toBe(ESTADOS.length * OPERACIONES_DE_TRANSICION.length - 12);
    // Casos que protegen la integridad: no se reabre, no se vuelve a escrutar, no se publica sin escrutinio
    expect(() => estadoDe('CERRADA').siguiente('iniciar')).toThrow(/no admite/);
    expect(() => estadoDe('PUBLICADA').siguiente('cancelar')).toThrow(/no admite/);
    expect(() => estadoDe('EN_ESCRUTINIO').siguiente('escrutar')).toThrow(/no admite/);
    expect(() => estadoDe('CERRADA').siguiente('publicar')).toThrow(/no admite/);
    expect(() => estadoDe('ARCHIVADA').siguiente('archivar')).toThrow(/no admite/);
  });

  test('propiedades de cada estado', () => {
    const con = (fn) => ESTADOS.filter((c) => fn(estadoDe(c)));
    expect(con((e) => e.esEditable())).toEqual(['BORRADOR', 'CONFIGURADA']);
    expect(con((e) => e.recibeVotos())).toEqual(['EN_CURSO']);
    expect(con((e) => e.enListadoPublico())).toEqual(['EN_CURSO', 'CERRADA', 'EN_ESCRUTINIO', 'PUBLICADA']);
    expect(con((e) => !e.visibleAlPublico())).toEqual(['BORRADOR', 'CONFIGURADA']);
    expect(con((e) => e.faseConResultados())).toEqual(['EN_ESCRUTINIO', 'PUBLICADA', 'ARCHIVADA']);
    expect(con((e) => e.resultadosPublicos())).toEqual(['PUBLICADA', 'ARCHIVADA']);
    expect(con((e) => !e.admitePersonal())).toEqual(['ARCHIVADA']);
    expect(con((e) => e.alModificarConfiguracion() !== null)).toEqual(['CONFIGURADA']);
    expect(estadoDe('CONFIGURADA').alModificarConfiguracion()).toBe('volverABorrador');
  });
});

describe('Conservación de las reglas existentes', () => {
  test('accionesPermitidas da exactamente lo mismo que la implementación anterior en TODOS los estados y combinaciones de roles', () => {
    let casos = 0;
    for (const estado of ESTADOS) {
      for (const escrutinio of [null, '{"totalVotos":1}']) {
        for (const r of ROLES) {
          const eleccion = { estado, escrutinio };
          expect([...accionesPermitidas(eleccion, r)].sort()).toEqual([...accionesAnteriores(eleccion, r)].sort());
          casos += 1;
        }
      }
    }
    expect(casos).toBe(8 * 2 * 16);
  });
});

describe('Contexto CicloVidaEleccion contra la base real', () => {
  let bd; let s; let id;
  const admin = { operadorId: 1, usuario: 'admin', adminPlataforma: true };
  const fila = () => bd.prepare('SELECT * FROM elecciones WHERE id = ?').get(id);
  const enE = (fn) => Auditoria.conContexto({ eleccionId: id, actor: 'admin' }, fn);

  beforeEach(() => {
    bd = abrirBaseDatos(':memory:');
    s = crearServicios(bd);
    s.operadores.asegurarAdministradorInicial();
    id = s.elecciones.crear({ nombre: 'Prueba State', tipo: 'OTRA', modalidad: 'VIRTUAL' }, admin);
  });
  afterEach(() => bd.close());

  test('transitar valida con el estado actual, persiste el nuevo estado y lo audita con origen y destino', () => {
    const ciclo = new CicloVidaEleccion(fila());
    expect(ciclo.estado).toBeInstanceOf(EstadoBorrador);
    const nuevo = enE(() => ciclo.transitar('cancelar', { bd, auditoria: s.auditoria, evento: 'Eleccion cancelada', contexto: { justificacion: 'Prueba del patrón' } }));
    expect(nuevo).toBeInstanceOf(EstadoCancelada);
    expect(ciclo.estado).toBe(nuevo);
    expect(ciclo.eleccion.estado).toBe('CANCELADA');
    expect(fila().estado).toBe('CANCELADA');
    const ultima = s.auditoria.listar(id, { limite: 1 })[0];
    expect(ultima).toMatchObject({ mensaje: 'Eleccion cancelada', actor: 'admin', contexto: { desde: 'BORRADOR', hasta: 'CANCELADA', justificacion: 'Prueba del patrón' } });
    expect(s.auditoria.verificar(id).integra).toBe(true);
  });

  test('una transición no admitida se rechaza ANTES de tocar la base y sin auditar nada', () => {
    const ciclo = new CicloVidaEleccion(fila());
    const entradas = s.auditoria.verificar(id).total;
    expect(() => ciclo.transitar('publicar', { bd, auditoria: s.auditoria, evento: 'x' })).toThrow(expect.objectContaining({ codigo: 'TRANSICION_NO_PERMITIDA' }));
    expect(fila().estado).toBe('BORRADOR');
    expect(ciclo.estado).toBeInstanceOf(EstadoBorrador);
    expect(s.auditoria.verificar(id).total).toBe(entradas);
  });

  test('defensa en profundidad: aunque se salte el patrón, el trigger de la base rechaza la transición', () => {
    expect(() => bd.prepare("UPDATE elecciones SET estado = 'PUBLICADA' WHERE id = ?").run(id)).toThrow(/TRANSICION_NO_PERMITIDA/);
    expect(fila().estado).toBe('BORRADOR');
  });

  test('CONFIGURADA reacciona a una modificación volviendo a borrador; los demás estados no cambian', () => {
    // Se fuerza CONFIGURADA por el propio contexto (sin revisión: aquí se prueba solo la reacción del estado)
    enE(() => new CicloVidaEleccion(fila()).transitar('configurar', { bd, auditoria: s.auditoria, evento: 'Eleccion marcada como configurada' }));
    const eleccion = fila();
    enE(() => invalidarRevision(bd, s.auditoria, eleccion));
    expect(eleccion.estado).toBe('BORRADOR');
    expect(fila().estado).toBe('BORRADOR');
    expect(s.auditoria.listar(id, { limite: 1 })[0]).toMatchObject({ nivel: 'WARN', mensaje: 'Eleccion vuelve a borrador', contexto: { motivo: expect.stringMatching(/configurada/) } });
    const antes = s.auditoria.verificar(id).total;
    enE(() => invalidarRevision(bd, s.auditoria, fila())); // en BORRADOR no hace nada
    expect(fila().estado).toBe('BORRADOR');
    expect(s.auditoria.verificar(id).total).toBe(antes);
  });

  test('los servicios pasan por el patrón: una operación fuera de su estado sigue respondiendo 403 y no cambia nada', () => {
    expect(() => enE(() => s.elecciones.iniciar(id, admin))).toThrow(expect.objectContaining({ status: 403, codigo: 'OPERACION_NO_PERMITIDA' }));
    expect(() => enE(() => s.escrutinio.publicar(id, {}, admin))).toThrow(expect.objectContaining({ status: 403 }));
    expect(fila().estado).toBe('BORRADOR');
    enE(() => s.elecciones.cancelar(id, 'Cancelación de prueba del patrón', admin));
    enE(() => s.elecciones.archivar(id, 'Archivo de prueba del patrón', admin));
    expect(fila().estado).toBe('ARCHIVADA');
    const ctx = s.elecciones.contexto(id, admin);
    expect(ctx.ciclo.estado).toBeInstanceOf(EstadoArchivada);
    // Archivada sin escrutinio (venía de cancelada): sin resultados ni gestión de personal
    expect(ctx.acciones).not.toContain('consultarResultados');
    expect(ctx.acciones).not.toContain('gestionarPersonal');
    expect(ctx.acciones).toEqual(expect.arrayContaining(['consultarAuditoria', 'duplicar']));
  });
});
