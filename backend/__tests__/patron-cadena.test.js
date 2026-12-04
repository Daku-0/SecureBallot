/**
 * Patrón Chain of Responsibility: validación previa de la solicitud de voto y de la de código
 * (backend/validacion/cadena-voto.js).
 */
process.env.SB_ADMIN_CLAVE = 'ClaveInicial2026';
const { abrirBaseDatos } = require('../bd/conexion');
const { crearServicios } = require('../app');
const { Auditoria } = require('../auditoria');
const { HttpError } = require('../http-utils');
const { texto, enteroId } = require('../servicios/comun');
const { usaPresencial, usaVirtual } = require('../dominio/ciclo-vida');
const { estadoDe } = require('../dominio/estados-eleccion');
const { VOTO_BLANCO } = require('../../Semana08_Composite/mesa-votacion');
const {
  SolicitudVoto, ValidadorVoto, EleccionRecibeVotos, DentroDelHorario, CanalValido, DocumentoValido, OpcionEnTarjeton,
  CanalHabilitado, SesionDeOperador, JuradoDeLaMesa, MesaAsignadaSegunRegla, DispositivoValido,
  armarCadena, cadenaVoto, cadenaPedirCodigo,
} = require('../validacion/cadena-voto');

// ------------------------------------------------------------------------------------------------
// Implementación ANTERIOR (copiada de backend/servicios/votacion.js antes del patrón), solo la parte
// de validación previa a la Facade. `ahora` reemplaza a Date.now() para poder fijar el horario.
// Devuelve los valores normalizados que usaba el resto del proceso, o lanza el mismo HttpError.
function votarAntes(bd, e, solicitud, identidad, ahora) {
  if (!estadoDe(e.estado).recibeVotos()) throw new HttpError(409, 'La elección no está recibiendo votos', 'VOTACION_NO_DISPONIBLE');
  if (ahora < Date.parse(e.fecha_apertura) || ahora >= Date.parse(e.fecha_cierre)) {
    throw new HttpError(409, 'La votación está fuera del horario de la elección', 'FUERA_DE_HORARIO');
  }
  const reglas = JSON.parse(e.reglas);
  const canal = solicitud.canal === 'virtual' || solicitud.canal === 'VIRTUAL' ? 'VIRTUAL' : solicitud.canal === 'presencial' || solicitud.canal === 'PRESENCIAL' ? 'PRESENCIAL' : null;
  if (!canal) throw new HttpError(400, 'El canal debe ser presencial o virtual', 'CANAL_INVALIDO');
  const documento = texto(String(solicitud.documento ?? ''), 21).replace(/\s/g, '');
  if (!/^[A-Za-z0-9-]{4,20}$/.test(documento)) throw new HttpError(400, 'El documento debe tener entre 4 y 20 letras, números o guiones', 'DOCUMENTO_INVALIDO');
  const activas = new Set(bd.prepare("SELECT id FROM opciones WHERE eleccion_id = ? AND estado = 'ACTIVA'").all(e.id).map((o) => String(o.id)));
  const clave = String(solicitud.opcion ?? '');
  if (!(activas.has(clave) || (clave === VOTO_BLANCO && reglas.votoEnBlanco !== false))) {
    throw new HttpError(400, 'La opción marcada no está en el tarjetón', 'CANDIDATO_INVALIDO');
  }
  let mesa = null; let votante = null; let dispositivoId = null;
  if (canal === 'PRESENCIAL') {
    if (!usaPresencial(e.modalidad)) throw new HttpError(409, 'Esta elección no tiene canal presencial', 'CANAL_NO_DISPONIBLE');
    if (!identidad?.operadorId) throw new HttpError(403, 'El voto presencial lo habilita el jurado de la mesa con su sesión', 'OPERACION_NO_PERMITIDA');
    const mesaId = enteroId(solicitud.mesaId, 'Mesa');
    const asignado = bd.prepare("SELECT 1 FROM asignaciones WHERE eleccion_id = ? AND operador_id = ? AND rol = 'JURADO' AND mesa_id = ? AND hasta IS NULL")
      .get(e.id, identidad.operadorId, mesaId);
    if (!asignado) {
      const esJurado = bd.prepare("SELECT 1 FROM asignaciones WHERE eleccion_id = ? AND operador_id = ? AND rol = 'JURADO' AND hasta IS NULL").get(e.id, identidad.operadorId);
      if (!esJurado) throw new HttpError(403, 'Solo un jurado de la elección habilita votos presenciales', 'OPERACION_NO_PERMITIDA');
      throw new HttpError(403, 'Esta mesa no está asignada a tu cuenta de jurado', 'MESA_NO_ASIGNADA');
    }
    mesa = bd.prepare('SELECT * FROM mesas WHERE id = ? AND eleccion_id = ?').get(mesaId, e.id);
    votante = bd.prepare('SELECT * FROM votantes WHERE eleccion_id = ? AND documento = ?').get(e.id, documento);
    if (reglas.mesaAsignadaObligatoria && votante && votante.mesa_id !== mesa.id) {
      throw new HttpError(422, 'Este votante no está asignado a esta mesa', 'MESA_INCORRECTA');
    }
  } else {
    if (!usaVirtual(e.modalidad)) throw new HttpError(409, 'Esta elección no tiene canal virtual', 'CANAL_NO_DISPONIBLE');
    const dispositivo = texto(String(solicitud.dispositivoId ?? ''), 64);
    if (!/^[\w-]{8,64}$/.test(dispositivo)) throw new HttpError(400, 'Falta el identificador del dispositivo', 'DISPOSITIVO_INVALIDO');
    dispositivoId = dispositivo;
  }
  return { canal, documento, opcion: clave, mesaId: mesa?.id ?? null, votanteId: votante?.id ?? null, dispositivoId };
}

function pedirCodigoAntes(e, documentoEntrada, ahora) {
  if (!usaVirtual(e.modalidad)) throw new HttpError(409, 'Esta elección no tiene canal virtual', 'CANAL_NO_DISPONIBLE');
  if (!estadoDe(e.estado).recibeVotos()) throw new HttpError(409, 'La elección no está recibiendo votos', 'VOTACION_NO_DISPONIBLE');
  if (ahora < Date.parse(e.fecha_apertura) || ahora >= Date.parse(e.fecha_cierre)) {
    throw new HttpError(409, 'La votación está fuera del horario de la elección', 'FUERA_DE_HORARIO');
  }
  const documento = texto(String(documentoEntrada ?? ''), 21).replace(/\s/g, '');
  if (!/^[A-Za-z0-9-]{4,20}$/.test(documento)) throw new HttpError(400, 'El documento debe tener entre 4 y 20 letras, números o guiones', 'DOCUMENTO_INVALIDO');
  return { documento };
}

/** Resultado comparable: el error (estado, código y mensaje exactos) o los valores normalizados. */
function resultado(fn) {
  try { return { ok: fn() }; } catch (e) {
    if (!(e instanceof HttpError)) throw e;
    return { error: { status: e.status, codigo: e.codigo, mensaje: e.message } };
  }
}
const deLaCadena = (s) => ({
  canal: s.canal, documento: s.documento, opcion: s.opcion, mesaId: s.mesa?.id ?? null, votanteId: s.votante?.id ?? null, dispositivoId: s.dispositivoId,
});

// ------------------------------------------------------------------------------------------------
let bd; let s;
const admin = { operadorId: 1, usuario: 'admin', adminPlataforma: true };
const E = {}; // elecciones de prueba
let jurado; let otroOperador;
const fila = (id) => bd.prepare('SELECT * FROM elecciones WHERE id = ?').get(id);

/** Crea una elección; si `iniciar`, la deja EN_CURSO (con lo que exige la revisión). */
function crearEleccion(nombre, modalidad, { reglas = {}, iniciar = true } = {}) {
  const id = s.elecciones.crear({
    nombre, tipo: 'OTRA', modalidad, reglas,
    fechaApertura: new Date(Date.now() - 3600000).toISOString(), fechaCierre: new Date(Date.now() + 3600000).toISOString(),
  }, admin);
  return Auditoria.conContexto({ eleccionId: id, actor: 'admin' }, () => {
    const datos = { id, mesas: [], opciones: [] };
    if (modalidad !== 'VIRTUAL') datos.mesas = s.estructura.crearMesas(id, { cantidad: 2 }, admin);
    datos.opciones.push(s.candidatos.crear(id, { nombre: 'Opción A' }, admin));
    datos.opciones.push(s.candidatos.crear(id, { nombre: 'Opción Retirada' }, admin));
    s.candidatos.cambiarEstado(id, datos.opciones[1], 'RETIRADA', admin);
    const mesa = (i) => (datos.mesas[i] ? `Mesa ${i + 1}` : '');
    s.votantes.crear(id, { documento: '1001', nombre: 'En Mesa Uno', telefono: '+573005550001', mesa: mesa(0) }, admin);
    s.votantes.crear(id, { documento: '1002', nombre: 'En Mesa Dos', telefono: '+573005550002', mesa: mesa(1) }, admin);
    s.votantes.crear(id, { documento: '1003', nombre: 'Sin Mesa', telefono: '+573005550003' }, admin);
    for (const m of datos.mesas) s.personal.asignar(id, { operadorId: jurado.id, rol: 'JURADO', mesaId: m }, admin);
    if (iniciar) { s.elecciones.marcarConfigurada(id, admin); s.elecciones.iniciar(id, admin); }
    return datos;
  });
}

beforeAll(() => {
  bd = abrirBaseDatos(':memory:');
  s = crearServicios(bd);
  s.operadores.asegurarAdministradorInicial();
  jurado = s.operadores.crear({ usuario: 'jurado.cadena', nombre: 'Jurado Cadena', contrasena: 'Temporal2026x' });
  otroOperador = s.operadores.crear({ usuario: 'otro.operador', nombre: 'Otro Operador', contrasena: 'Temporal2026x' });
  E.mixta = crearEleccion('Mixta', 'MIXTA');
  E.mixtaEstricta = crearEleccion('Mixta estricta', 'MIXTA', { reglas: { mesaAsignadaObligatoria: true } });
  E.sinBlanco = crearEleccion('Sin blanco', 'MIXTA', { reglas: { votoEnBlanco: false } });
  E.presencial = crearEleccion('Presencial', 'PRESENCIAL');
  E.virtual = crearEleccion('Virtual', 'VIRTUAL');
  E.borrador = crearEleccion('Borrador', 'MIXTA', { iniciar: false });
});
afterAll(() => bd.close());

describe('Mecánica de la cadena', () => {
  test('armarCadena enlaza los eslabones en orden y el último devuelve la solicitud', () => {
    const a = new CanalValido(); const b = new DocumentoValido(); const c = new DispositivoValido();
    expect(armarCadena(a, b, c)).toBe(a);
    expect(a.siguiente).toBe(b);
    expect(b.siguiente).toBe(c);
    expect(c.siguiente).toBeNull();
    const sol = new SolicitudVoto({ bd, eleccion: fila(E.mixta.id), entrada: { canal: 'virtual', documento: '1001', dispositivoId: 'dispositivo-1' } });
    expect(a.validar(sol)).toBe(sol);
    expect(() => armarCadena()).toThrow(/al menos un eslabón/);
  });

  test('cada eslabón decide si pasa al siguiente: el primero que falla detiene la solicitud', () => {
    const visitados = [];
    class Espia extends ValidadorVoto {
      constructor(nombre, falla = false) { super(); this.nombre = nombre; this.falla = falla; }
      validar(sol) {
        visitados.push(this.nombre);
        if (this.falla) throw new HttpError(400, `falla ${this.nombre}`, 'X');
        return this.pasarAlSiguiente(sol);
      }
    }
    const cadena = armarCadena(new Espia('A'), new Espia('B', true), new Espia('C'));
    expect(() => cadena.validar({})).toThrow('falla B');
    expect(visitados).toEqual(['A', 'B']);
  });

  test('el Handler base es abstracto y solo admite eslabones del mismo tipo', () => {
    expect(() => new ValidadorVoto().validar({})).toThrow(/debe implementarse/);
    expect(() => new CanalValido().establecerSiguiente({ validar() {} })).toThrow(/ValidadorVoto/);
    expect(() => new CanalHabilitado('POSTAL')).toThrow(/Canal no válido/);
  });

  test('las cadenas de cada flujo tienen los eslabones previstos y en orden', () => {
    const nombres = (primero) => { const r = []; for (let e = primero; e; e = e.siguiente) r.push(e.constructor.name + (e.canal ? `(${e.canal})` : '')); return r; };
    const comunes = ['EleccionRecibeVotos', 'DentroDelHorario', 'CanalValido', 'DocumentoValido', 'OpcionEnTarjeton'];
    expect(nombres(cadenaVoto('presencial'))).toEqual([...comunes, 'CanalHabilitado(PRESENCIAL)', 'SesionDeOperador', 'JuradoDeLaMesa', 'MesaAsignadaSegunRegla']);
    expect(nombres(cadenaVoto('VIRTUAL'))).toEqual([...comunes, 'CanalHabilitado(VIRTUAL)', 'DispositivoValido']);
    expect(nombres(cadenaVoto('postal'))).toEqual(comunes);
    expect(nombres(cadenaPedirCodigo())).toEqual(['CanalHabilitado(VIRTUAL)', 'EleccionRecibeVotos', 'DentroDelHorario', 'DocumentoValido']);
  });
});

describe('Eslabones aislados: aceptan, rechazan con su error exacto y normalizan', () => {
  const sol = (eleccionId, entrada = {}, identidad = null) => new SolicitudVoto({ bd, eleccion: fila(eleccionId), identidad, entrada });
  const err = (fn) => resultado(fn).error;

  test('EleccionRecibeVotos', () => {
    expect(() => new EleccionRecibeVotos().validar(sol(E.mixta.id))).not.toThrow();
    expect(err(() => new EleccionRecibeVotos().validar(sol(E.borrador.id)))).toEqual({ status: 409, codigo: 'VOTACION_NO_DISPONIBLE', mensaje: 'La elección no está recibiendo votos' });
  });

  test('DentroDelHorario: apertura incluida, cierre excluido', () => {
    const e = fila(E.mixta.id);
    const con = (t) => () => new DentroDelHorario({ ahora: () => t }).validar(sol(E.mixta.id));
    expect(con(Date.parse(e.fecha_apertura))).not.toThrow();
    expect(err(con(Date.parse(e.fecha_cierre)))).toEqual({ status: 409, codigo: 'FUERA_DE_HORARIO', mensaje: 'La votación está fuera del horario de la elección' });
    expect(err(con(Date.parse(e.fecha_apertura) - 1)).codigo).toBe('FUERA_DE_HORARIO');
  });

  test('CanalValido normaliza a PRESENCIAL | VIRTUAL', () => {
    const v = sol(E.mixta.id, { canal: 'virtual' }); new CanalValido().validar(v); expect(v.canal).toBe('VIRTUAL');
    const p = sol(E.mixta.id, { canal: 'PRESENCIAL' }); new CanalValido().validar(p); expect(p.canal).toBe('PRESENCIAL');
    expect(err(() => new CanalValido().validar(sol(E.mixta.id, { canal: 'Virtual' })))).toEqual({ status: 400, codigo: 'CANAL_INVALIDO', mensaje: 'El canal debe ser presencial o virtual' });
  });

  test('DocumentoValido quita espacios y valida el formato', () => {
    const d = sol(E.mixta.id, { documento: ' 10 01 ' }); new DocumentoValido().validar(d); expect(d.documento).toBe('1001');
    expect(err(() => new DocumentoValido().validar(sol(E.mixta.id, { documento: '12' })))).toEqual({ status: 400, codigo: 'DOCUMENTO_INVALIDO', mensaje: 'El documento debe tener entre 4 y 20 letras, números o guiones' });
  });

  test('OpcionEnTarjeton: opción activa o voto en blanco si la regla lo admite', () => {
    const [activa, retirada] = E.mixta.opciones;
    const o = sol(E.mixta.id, { opcion: activa }); new OpcionEnTarjeton().validar(o); expect(o.opcion).toBe(String(activa));
    expect(() => new OpcionEnTarjeton().validar(sol(E.mixta.id, { opcion: 'VOTO_BLANCO' }))).not.toThrow();
    const rechazo = { status: 400, codigo: 'CANDIDATO_INVALIDO', mensaje: 'La opción marcada no está en el tarjetón' };
    expect(err(() => new OpcionEnTarjeton().validar(sol(E.mixta.id, { opcion: retirada })))).toEqual(rechazo);
    expect(err(() => new OpcionEnTarjeton().validar(sol(E.sinBlanco.id, { opcion: 'VOTO_BLANCO' })))).toEqual(rechazo);
  });

  test('CanalHabilitado según la modalidad', () => {
    expect(err(() => new CanalHabilitado('PRESENCIAL').validar(sol(E.virtual.id)))).toEqual({ status: 409, codigo: 'CANAL_NO_DISPONIBLE', mensaje: 'Esta elección no tiene canal presencial' });
    expect(err(() => new CanalHabilitado('VIRTUAL').validar(sol(E.presencial.id)))).toEqual({ status: 409, codigo: 'CANAL_NO_DISPONIBLE', mensaje: 'Esta elección no tiene canal virtual' });
    expect(() => new CanalHabilitado('VIRTUAL').validar(sol(E.mixta.id))).not.toThrow();
  });

  test('SesionDeOperador', () => {
    expect(err(() => new SesionDeOperador().validar(sol(E.mixta.id)))).toEqual({ status: 403, codigo: 'OPERACION_NO_PERMITIDA', mensaje: 'El voto presencial lo habilita el jurado de la mesa con su sesión' });
  });

  test('JuradoDeLaMesa: valida la mesa, distingue jurado de otra mesa y operador sin rol, y carga la mesa', () => {
    const [m1, m2] = E.mixta.mesas;
    const j = { operadorId: jurado.id };
    const ok = sol(E.mixta.id, { mesaId: m1 }, j); new JuradoDeLaMesa().validar(ok); expect(ok.mesa.id).toBe(m1);
    expect(err(() => new JuradoDeLaMesa().validar(sol(E.mixta.id, { mesaId: 'x' }, j)))).toEqual({ status: 400, codigo: 'DATOS_INVALIDOS', mensaje: 'Mesa no válido' });
    expect(err(() => new JuradoDeLaMesa().validar(sol(E.mixta.id, { mesaId: E.presencial.mesas[0] }, j)))).toMatchObject({ status: 403, codigo: 'MESA_NO_ASIGNADA' });
    expect(err(() => new JuradoDeLaMesa().validar(sol(E.mixta.id, { mesaId: m2 }, { operadorId: otroOperador.id })))).toEqual({ status: 403, codigo: 'OPERACION_NO_PERMITIDA', mensaje: 'Solo un jurado de la elección habilita votos presenciales' });
  });

  test('MesaAsignadaSegunRegla: solo exige la mesa con la regla activa y si el votante existe', () => {
    const [m1, m2] = E.mixtaEstricta.mesas;
    const pasar = (eleccion, documento, mesaId) => () => {
      const x = sol(eleccion.id, { mesaId }); x.documento = documento; x.mesa = bd.prepare('SELECT * FROM mesas WHERE id = ?').get(mesaId);
      return new MesaAsignadaSegunRegla().validar(x);
    };
    expect(pasar(E.mixtaEstricta, '1001', m1)().votante.documento).toBe('1001');
    expect(err(pasar(E.mixtaEstricta, '1001', m2))).toEqual({ status: 422, codigo: 'MESA_INCORRECTA', mensaje: 'Este votante no está asignado a esta mesa' });
    expect(pasar(E.mixtaEstricta, '9999', m2)().votante).toBeUndefined(); // documento desconocido: lo rechaza la Facade
    expect(() => pasar(E.mixta, '1001', E.mixta.mesas[1])()).not.toThrow(); // sin la regla
  });

  test('DispositivoValido normaliza y valida', () => {
    const d = sol(E.virtual.id, { dispositivoId: 'dispositivo-123' }); new DispositivoValido().validar(d); expect(d.dispositivoId).toBe('dispositivo-123');
    expect(err(() => new DispositivoValido().validar(sol(E.virtual.id, { dispositivoId: 'corto' })))).toEqual({ status: 400, codigo: 'DISPOSITIVO_INVALIDO', mensaje: 'Falta el identificador del dispositivo' });
  });
});

describe('Equivalencia con la implementación anterior', () => {
  test('voto: misma respuesta (error exacto o valores normalizados) en todas las combinaciones', () => {
    const elecciones = [E.mixta, E.mixtaEstricta, E.sinBlanco, E.presencial, E.virtual, E.borrador];
    const identidades = [null, { operadorId: jurado.id }, { operadorId: otroOperador.id }];
    const canales = ['presencial', 'VIRTUAL', 'virtual', 'Virtual', undefined];
    const documentos = ['1001', ' 10 02 ', '1003', '9999', '!!', undefined];
    let casos = 0; const codigos = new Set();
    for (const el of elecciones) {
      const e = fila(el.id);
      const horarios = [Date.now(), Date.parse(e.fecha_cierre)];
      const opciones = [String(el.opciones[0]), String(el.opciones[1]), 'VOTO_BLANCO', 'nada'];
      const mesas = [el.mesas[0], el.mesas[1], E.presencial.mesas[0], 'x'];
      for (const ahora of horarios) for (const identidad of identidades) for (const canal of canales) for (const documento of documentos)
        for (const opcion of opciones) for (const mesaId of mesas) for (const dispositivoId of ['dispositivo-prueba-1', 'corto']) {
          const entrada = { canal, documento, opcion, mesaId, dispositivoId };
          const antes = resultado(() => votarAntes(bd, e, { ...entrada }, identidad, ahora));
          const ahoraCadena = resultado(() => deLaCadena(cadenaVoto(entrada.canal, { ahora: () => ahora }).validar(new SolicitudVoto({ bd, eleccion: e, identidad, entrada: { ...entrada } }))));
          expect(ahoraCadena).toEqual(antes);
          casos += 1;
          codigos.add(antes.error?.codigo ?? 'OK');
        }
    }
    // Se recorrieron todas las salidas posibles de la validación previa
    expect([...codigos].sort()).toEqual(['CANAL_INVALIDO', 'CANAL_NO_DISPONIBLE', 'CANDIDATO_INVALIDO', 'DATOS_INVALIDOS', 'DISPOSITIVO_INVALIDO',
      'DOCUMENTO_INVALIDO', 'FUERA_DE_HORARIO', 'MESA_INCORRECTA', 'MESA_NO_ASIGNADA', 'OK', 'OPERACION_NO_PERMITIDA', 'VOTACION_NO_DISPONIBLE']);
    expect(casos).toBe(6 * 2 * 3 * 5 * 6 * 4 * 4 * 2);
  });

  test('pedir código: misma respuesta en todas las combinaciones', () => {
    let casos = 0;
    for (const el of [E.mixta, E.presencial, E.virtual, E.borrador]) {
      const e = fila(el.id);
      for (const ahora of [Date.now(), Date.parse(e.fecha_cierre), Date.parse(e.fecha_apertura) - 1]) {
        for (const documento of ['1001', ' 1 0 0 3', 'x', undefined, '123456789012345678901']) {
          const antes = resultado(() => pedirCodigoAntes(e, documento, ahora));
          const ahoraCadena = resultado(() => ({ documento: cadenaPedirCodigo({ ahora: () => ahora }).validar(new SolicitudVoto({ bd, eleccion: e, entrada: { documento } })).documento }));
          expect(ahoraCadena).toEqual(antes);
          casos += 1;
        }
      }
    }
    expect(casos).toBe(4 * 3 * 5);
  });
});

describe('Garantías e integración', () => {
  test('la cadena no persiste ni audita nada, pase o falle', () => {
    const tablas = ['votantes', 'participacion', 'conteos', 'comprobantes', 'codigos_otp', 'auditoria', 'mesas', 'elecciones'];
    const foto = () => Object.fromEntries(tablas.map((t) => [t, bd.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n]));
    const antes = foto();
    const e = fila(E.mixtaEstricta.id);
    for (const entrada of [
      { canal: 'presencial', documento: '1001', opcion: String(E.mixtaEstricta.opciones[0]), mesaId: E.mixtaEstricta.mesas[0] },
      { canal: 'presencial', documento: '1001', opcion: String(E.mixtaEstricta.opciones[0]), mesaId: E.mixtaEstricta.mesas[1] },
      { canal: 'virtual', documento: '1003', opcion: 'VOTO_BLANCO', dispositivoId: 'dispositivo-prueba-1' },
    ]) resultado(() => cadenaVoto(entrada.canal).validar(new SolicitudVoto({ bd, eleccion: e, identidad: { operadorId: jurado.id }, entrada })));
    expect(foto()).toEqual(antes);
  });

  test('una regla nueva se agrega como eslabón, sin modificar los existentes', () => {
    class DocumentoNoBloqueado extends ValidadorVoto {
      constructor(bloqueados) { super(); this.bloqueados = new Set(bloqueados); }
      validar(sol) {
        if (this.bloqueados.has(sol.documento)) throw new HttpError(403, 'Documento bloqueado', 'DOCUMENTO_BLOQUEADO');
        return this.pasarAlSiguiente(sol);
      }
    }
    const e = fila(E.virtual.id);
    const entrada = { canal: 'virtual', documento: '1002', opcion: String(E.virtual.opciones[0]), dispositivoId: 'dispositivo-prueba-1' };
    const cadena = armarCadena(new EleccionRecibeVotos(), new CanalValido(), new DocumentoValido(), new DocumentoNoBloqueado(['1002']), new DispositivoValido());
    expect(resultado(() => cadena.validar(new SolicitudVoto({ bd, eleccion: e, entrada }))).error.codigo).toBe('DOCUMENTO_BLOQUEADO');
    expect(resultado(() => cadena.validar(new SolicitudVoto({ bd, eleccion: e, entrada: { ...entrada, documento: '1001' } }))).ok).toBeInstanceOf(SolicitudVoto);
  });

  test('el servicio usa la cadena: los valores normalizados llegan a la Facade y el voto se registra', () => {
    const id = E.mixta.id;
    const r = Auditoria.conContexto({ eleccionId: id }, () => s.votacion.votar(id, { canal: 'PRESENCIAL', documento: ' 10 01 ', opcion: String(E.mixta.opciones[0]), mesaId: E.mixta.mesas[0] }, { operadorId: jurado.id, usuario: 'jurado.cadena' }));
    expect(r).toMatchObject({ exito: true, canal: 'PRESENCIAL', mesa: 'Mesa 1' });
    const participacion = bd.prepare('SELECT v.documento, p.canal, p.mesa_id FROM participacion p JOIN votantes v ON v.id = p.votante_id WHERE p.eleccion_id = ?').all(id);
    expect(participacion).toEqual([{ documento: '1001', canal: 'PRESENCIAL', mesa_id: E.mixta.mesas[0] }]);
    // Y un rechazo de la cadena llega al servicio con el mismo error
    expect(() => s.votacion.votar(id, { canal: 'presencial', documento: '1002', opcion: 'nada', mesaId: E.mixta.mesas[0] }, { operadorId: jurado.id }))
      .toThrow(expect.objectContaining({ status: 400, codigo: 'CANDIDATO_INVALIDO' }));
    expect(() => s.votacion.pedirCodigo(E.presencial.id, '1001')).toThrow(expect.objectContaining({ status: 409, codigo: 'CANAL_NO_DISPONIBLE' }));
  });
});
