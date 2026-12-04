/**
 * Conexion a la base de datos (SQLite incluido en Node: node:sqlite).
 *
 *  - Un solo archivo (por defecto datos/secureballot.db; SB_BD lo cambia).
 *  - WAL + foreign_keys + busy_timeout.
 *  - Migraciones numeradas en bd/migraciones/*.sql, aplicadas una sola vez y en orden.
 *  - transaccion(fn): BEGIN IMMEDIATE ... COMMIT; si fn lanza, ROLLBACK. Es reentrante
 *    (una transaccion anidada se ejecuta dentro de la exterior).
 */
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const RUTA_POR_DEFECTO = path.resolve(__dirname, '../../datos/secureballot.db');
const CARPETA_MIGRACIONES = path.join(__dirname, 'migraciones');

function aplicarMigraciones(bd) {
  bd.exec('CREATE TABLE IF NOT EXISTS migraciones (version INTEGER PRIMARY KEY, nombre TEXT NOT NULL, aplicada_en TEXT NOT NULL)');
  const aplicadas = new Set(bd.prepare('SELECT version FROM migraciones').all().map((f) => f.version));
  const archivos = fs.readdirSync(CARPETA_MIGRACIONES).filter((a) => /^\d{3}-.+\.sql$/.test(a)).sort();
  for (const archivo of archivos) {
    const version = Number(archivo.slice(0, 3));
    if (aplicadas.has(version)) continue;
    const sql = fs.readFileSync(path.join(CARPETA_MIGRACIONES, archivo), 'utf8');
    bd.exec('BEGIN');
    try {
      bd.exec(sql);
      bd.prepare('INSERT INTO migraciones (version, nombre, aplicada_en) VALUES (?, ?, ?)').run(version, archivo, new Date().toISOString());
      bd.exec('COMMIT');
    } catch (error) {
      bd.exec('ROLLBACK');
      throw new Error(`Fallo la migracion ${archivo}: ${error.message}`);
    }
  }
}

/** Abre (o crea) la base y la deja migrada. `ruta` ':memory:' sirve para pruebas. */
function abrirBaseDatos(ruta = process.env.SB_BD || RUTA_POR_DEFECTO) {
  if (ruta !== ':memory:') fs.mkdirSync(path.dirname(ruta), { recursive: true });
  const bd = new DatabaseSync(ruta);
  if (ruta !== ':memory:') bd.exec('PRAGMA journal_mode = WAL');
  bd.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL');
  aplicarMigraciones(bd);

  // Caché de sentencias preparadas: la mayoría de las consultas son fijas y prepararlas en cada
  // llamada costaba más que ejecutarlas (medido con mediciones/escala.js).
  const preparar = bd.prepare.bind(bd);
  const cache = new Map();
  bd.prepare = (sql) => {
    let sentencia = cache.get(sql);
    if (!sentencia) {
      if (cache.size >= 1000) cache.clear();
      sentencia = preparar(sql);
      cache.set(sql, sentencia);
    }
    return sentencia;
  };

  let profundidad = 0;
  bd.transaccion = (fn) => {
    if (profundidad > 0) return fn();
    bd.exec('BEGIN IMMEDIATE');
    profundidad += 1;
    try {
      const r = fn();
      bd.exec('COMMIT');
      return r;
    } catch (error) {
      bd.exec('ROLLBACK');
      throw error;
    } finally {
      profundidad -= 1;
    }
  };
  /** ¿Hay una transacción en curso? (lo exige el publicador de eventos: las reacciones van dentro de la operación) */
  bd.enTransaccion = () => profundidad > 0;
  bd.ruta = ruta;
  return bd;
}

module.exports = { abrirBaseDatos, RUTA_POR_DEFECTO };
