/** Importación de estructura y comportamiento con muchas mesas (servicios reales, SQLite en memoria). */
process.env.SB_ADMIN_CLAVE = 'ClaveInicial2026';
const { abrirBaseDatos } = require('../bd/conexion');
const { crearServicios } = require('../app');
const { Auditoria } = require('../auditoria');

const bd = abrirBaseDatos(':memory:');
const s = crearServicios(bd);
s.operadores.asegurarAdministradorInicial();
const admin = { operadorId: 1, usuario: 'admin', adminPlataforma: true };
const id = s.elecciones.crear({ nombre: 'Departamental', tipo: 'DEPARTAMENTAL', modalidad: 'PRESENCIAL' }, admin);
const enE = (fn) => Auditoria.conContexto({ eleccionId: id, actor: 'admin' }, fn);

test('la vista previa valida sin guardar y la confirmación crea niveles libres y mesas', () => {
  const filas = [
    { ruta: 'Departamento:Santander > Municipio:Girón > Puesto:Escuela 1', mesas: '3' },
    { ruta: 'Departamento:Santander > Municipio:Girón > Puesto:Escuela 2', mesas: 'A;B' },
    { ruta: 'Departamento:Santander > Municipio:Lebrija > Puesto:Colegio', mesas: '1' },
    { ruta: '', mesas: '2' },
  ];
  const previa = enE(() => s.estructura.importar(id, filas, { confirmar: false }, admin));
  expect(previa).toMatchObject({ filas: 4, validas: 3, mesas: 6, confirmada: false });
  expect(previa.errores).toEqual([{ fila: 4, error: 'Ruta vacía o mal formada' }]);
  expect(s.estructura.mesas(id)).toHaveLength(0);
  const r = enE(() => s.estructura.importar(id, filas.slice(0, 3), { confirmar: true }, admin));
  expect(r).toMatchObject({ confirmada: true, mesasCreadas: 6 });
  const arbol = s.estructura.arbol(id);
  expect(arbol.hijos).toHaveLength(1); // un solo departamento: las rutas comparten unidades
  const giron = arbol.hijos[0].hijos.find((n) => n.nombre === 'Girón');
  expect(giron.nivel).toBe('Municipio');
  expect(giron.hijos.map((p) => p.esPuesto)).toEqual([true, true]);
  // Reimportar no duplica unidades ni mesas
  expect(enE(() => s.estructura.importar(id, filas.slice(0, 3), { confirmar: true }, admin)).mesasCreadas).toBe(0);
});

test('miles de mesas en un lote, sin jerarquía fija (directamente en la raíz)', () => {
  const otra = s.elecciones.crear({ nombre: 'Lista de mesas', tipo: 'OTRA', modalidad: 'PRESENCIAL' }, admin);
  Auditoria.conContexto({ eleccionId: otra }, () => {
    for (let i = 0; i < 4; i++) s.estructura.crearMesas(otra, { cantidad: 500, prefijo: 'Mesa', desde: i * 500 + 1 }, admin);
  });
  expect(s.estructura.mesas(otra)).toHaveLength(2000);
  expect(s.estructura.arbol(otra).hijos.every((h) => h.tipo === 'mesa')).toBe(true);
  // Una elección virtual no admite mesas presenciales
  const virtual = s.elecciones.crear({ nombre: 'Virtual', tipo: 'OTRA', modalidad: 'VIRTUAL' }, admin);
  expect(() => Auditoria.conContexto({ eleccionId: virtual }, () => s.estructura.crearMesas(virtual, { cantidad: 1 }, admin))).toThrow(/virtual/);
});
