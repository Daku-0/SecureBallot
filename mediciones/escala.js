/**
 * Medición de escala de SecureBallot (servicios reales + SQLite en archivo, sin HTTP).
 *
 * Construye una elección con la estructura departamento → municipio → puesto → mesa,
 * importa el padrón, asigna jurados, vota, cierra, escruta y consulta resultados,
 * midiendo cada fase. No afirma límites: reporta lo medido en ESTA máquina.
 *
 * Uso: node mediciones/escala.js [mesas=2000] [votantes=200000] [votos=20000]
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.SB_ADMIN_CLAVE = 'MedicionEscala2026';
const { abrirBaseDatos } = require('../backend/bd/conexion');
const { crearServicios } = require('../backend/app');
const { Auditoria } = require('../backend/auditoria');

const [MESAS = 2000, VOTANTES = 200000, VOTOS = 20000] = process.argv.slice(2).map(Number);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-escala-'));
const ruta = path.join(dir, 'escala.db');
const bd = abrirBaseDatos(ruta);
const s = crearServicios(bd);
const resultados = [];
const medir = (fase, fn, unidades, etiqueta) => {
  const t0 = process.hrtime.bigint();
  const r = fn();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  resultados.push({ fase, ms: Math.round(ms), ...(unidades ? { porSegundo: Math.round((unidades * 1000) / ms), unidades: `${unidades} ${etiqueta}` } : {}) });
  return r;
};
const silencio = console.log; console.log = () => {};

s.operadores.asegurarAdministradorInicial();
const admin = { operadorId: 1, usuario: 'admin', adminPlataforma: true };
const conE = (id, fn) => Auditoria.conContexto({ eleccionId: id, actor: 'admin' }, fn);

const id = s.elecciones.crear({
  nombre: `Medición ${MESAS} mesas`, tipo: 'NACIONAL', modalidad: 'PRESENCIAL',
  fechaApertura: new Date(Date.now() - 60000).toISOString(), fechaCierre: new Date(Date.now() + 86400000).toISOString(),
}, admin);

// Estructura: 10 mesas por puesto, 10 puestos por municipio, 10 municipios por departamento
const filas = [];
const puestos = Math.ceil(MESAS / 10);
for (let p = 0; p < puestos; p++) {
  const d = Math.floor(p / 100); const m = Math.floor(p / 10);
  filas.push({ ruta: `Departamento:D${d} > Municipio:M${m} > Puesto:P${p}`, mesas: String(Math.min(10, MESAS - p * 10)) });
}
medir('Importar estructura', () => conE(id, () => s.estructura.importar(id, filas, { confirmar: true }, admin)), MESAS, 'mesas');
const mesas = s.estructura.mesas(id);
conE(id, () => { for (const n of ['Ana', 'Luis', 'Carla', 'Diego', 'Elena']) s.candidatos.crear(id, { nombre: n }, admin); });

// Padrón: cada votante con mesa asignada (ruta completa), importado en lotes de 50 000
const lote = 50000;
medir('Importar padrón', () => {
  for (let i = 0; i < VOTANTES; i += lote) {
    const filasV = [];
    for (let k = i; k < Math.min(i + lote, VOTANTES); k++) filasV.push({ documento: String(10000000 + k), nombre: `Votante ${k}`, mesa: mesas[k % mesas.length].rutaTexto });
    conE(id, () => s.votantes.importar(id, filasV, { confirmar: true }, admin));
  }
}, VOTANTES, 'votantes');

const jurado = s.operadores.crear({ usuario: 'jurado.escala', nombre: 'Jurado de medición', contrasena: 'Medicion2026x' });
medir('Asignar un jurado por mesa', () => conE(id, () => { for (const m of mesas) s.personal.asignar(id, { operadorId: jurado.id, rol: 'JURADO', mesaId: m.id }, admin); }), MESAS, 'asignaciones');
medir('Revisar e iniciar', () => conE(id, () => { s.elecciones.marcarConfigurada(id, admin); s.elecciones.iniciar(id, admin); }));

const identidadJurado = { operadorId: jurado.id, usuario: 'jurado.escala', adminPlataforma: false };
const opciones = s.candidatos.listar(id).map((o) => String(o.id));
let rechazos = 0;
medir('Votos presenciales (Facade, 1 transacción por voto)', () => conE(id, () => {
  for (let k = 0; k < VOTOS; k++) {
    const r = s.votacion.votar(id, { canal: 'presencial', documento: String(10000000 + k), opcion: opciones[k % opciones.length], mesaId: mesas[k % mesas.length].id }, identidadJurado);
    if (!r.exito) rechazos += 1;
  }
}), VOTOS, 'votos');

medir('Cerrar todas las mesas', () => conE(id, () => { for (const m of mesas) s.votacion.cerrarMesa(id, m.id, identidadJurado); }), MESAS, 'mesas');
const esc = medir('Escrutinio (Composite + actas + foto)', () => conE(id, () => s.escrutinio.iniciar(id, admin)));
const r1 = medir('Consulta de resultados (Proxy, primera)', () => conE(id, () => s.escrutinio.resultados(id, admin)));
medir('Consulta de resultados (Proxy, en caché)', () => conE(id, () => s.escrutinio.resultados(id, admin)));
const v = medir('Verificar cadena de auditoría', () => s.auditoria.verificar(id));
medir('Página del padrón (50, con filtro de participación)', () => conE(id, () => s.votantes.listar(id, { participacion: 'voto', pagina: 10 }, admin)));

console.log = silencio;
bd.close();
const tamano = fs.statSync(ruta).size + (fs.existsSync(`${ruta}-wal`) ? fs.statSync(`${ruta}-wal`).size : 0);
console.log(`\nSecureBallot · medición de escala (${os.cpus()[0].model}, Node ${process.version})`);
console.log(`Elección: ${MESAS} mesas, ${VOTANTES} votantes, ${VOTOS} votos (${rechazos} rechazados)\n`);
console.table(resultados);
console.log(`Escrutinio consistente: ${esc.consistente} · total escrutado: ${r1.totalVotos} · entradas de auditoría: ${v.total} (íntegra: ${v.integra})`);
console.log(`Tamaño de la base: ${(tamano / 1048576).toFixed(1)} MiB`);
fs.rmSync(dir, { recursive: true, force: true });
