/**
 * Cuentas de operadores de la plataforma. Las crea el administrador de la
 * plataforma; no hay usuarios fijos. Contraseñas con scrypt y sal propia.
 */
const crypto = require('crypto');
const { HttpError } = require('../http-utils');
const { texto, requerido, enteroId, ahoraISO } = require('./comun');

const RE_USUARIO = /^[a-z0-9][a-z0-9._-]{2,39}$/i;

function hashContrasena(contrasena, sal = crypto.randomBytes(16)) {
  return { sal, hash: crypto.scryptSync(String(contrasena), sal, 32) };
}

function validarContrasena(c) {
  if (typeof c !== 'string' || c.length < 10 || c.length > 128 || !/[A-Za-z]/.test(c) || !/\d/.test(c)) {
    throw new HttpError(400, 'La contraseña debe tener entre 10 y 128 caracteres, con letras y números', 'CONTRASENA_DEBIL');
  }
  return c;
}

const publico = (f) => f && ({
  id: f.id, usuario: f.usuario, nombre: f.nombre, adminPlataforma: f.admin_plataforma === 1,
  activo: f.activo === 1, debeCambiarContrasena: f.debe_cambiar === 1, creadoEn: f.creado_en,
});

class ServicioOperadores {
  constructor(bd, auditoria) { this.bd = bd; this.auditoria = auditoria; }

  porId(id) {
    const f = this.bd.prepare('SELECT * FROM operadores WHERE id = ?').get(enteroId(id, 'Operador'));
    if (!f) throw new HttpError(404, 'El operador no existe', 'OPERADOR_INEXISTENTE');
    return f;
  }

  listar({ q = '', soloActivos = false } = {}) {
    const filtro = `%${texto(q, 40)}%`;
    return this.bd.prepare(`SELECT * FROM operadores WHERE (usuario LIKE ? OR nombre LIKE ?) ${soloActivos ? 'AND activo = 1' : ''}
      ORDER BY activo DESC, nombre LIMIT 500`).all(filtro, filtro).map(publico);
  }

  crear({ usuario, nombre, contrasena, adminPlataforma = false }) {
    const u = texto(usuario, 40);
    if (!RE_USUARIO.test(u)) throw new HttpError(400, 'Usuario: 3 a 40 caracteres (letras, números, punto, guion)', 'DATOS_INVALIDOS');
    const n = requerido(nombre, 'Nombre', { min: 3, max: 80 });
    const { sal, hash } = hashContrasena(validarContrasena(contrasena));
    if (this.bd.prepare('SELECT 1 FROM operadores WHERE usuario = ?').get(u)) throw new HttpError(409, 'Ya existe un operador con ese usuario', 'USUARIO_DUPLICADO');
    const r = this.bd.prepare('INSERT INTO operadores (usuario, nombre, sal, hash, admin_plataforma, debe_cambiar, creado_en) VALUES (?, ?, ?, ?, ?, 1, ?)')
      .run(u, n, sal, hash, adminPlataforma === true ? 1 : 0, ahoraISO());
    this.auditoria.registrar('INFO', 'Operador creado', { usuario: u, adminPlataforma: adminPlataforma === true }, { eleccionId: null });
    return publico(this.porId(r.lastInsertRowid));
  }

  actualizar(id, { nombre, activo, adminPlataforma }, actorId) {
    const actual = this.porId(id);
    const cambios = {};
    if (nombre !== undefined) cambios.nombre = requerido(nombre, 'Nombre', { min: 3, max: 80 });
    if (activo !== undefined) cambios.activo = activo === true ? 1 : 0;
    if (adminPlataforma !== undefined) cambios.admin_plataforma = adminPlataforma === true ? 1 : 0;
    const pierdeAdmin = (cambios.activo === 0 || cambios.admin_plataforma === 0) && actual.admin_plataforma === 1 && actual.activo === 1;
    if (pierdeAdmin) {
      if (actual.id === actorId) throw new HttpError(409, 'No puedes quitarte tu propio acceso de administrador ni desactivarte', 'OPERACION_NO_PERMITIDA');
      const otros = this.bd.prepare('SELECT COUNT(*) n FROM operadores WHERE admin_plataforma = 1 AND activo = 1 AND id <> ?').get(actual.id).n;
      if (otros === 0) throw new HttpError(409, 'Debe quedar al menos un administrador de la plataforma activo', 'OPERACION_NO_PERMITIDA');
    }
    const claves = Object.keys(cambios);
    if (claves.length) {
      this.bd.prepare(`UPDATE operadores SET ${claves.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...claves.map((c) => cambios[c]), actual.id);
      if (cambios.activo === 0) this.bd.prepare('DELETE FROM sesiones WHERE operador_id = ?').run(actual.id);
      this.auditoria.registrar('INFO', 'Operador actualizado', { usuario: actual.usuario, cambios: { ...cambios } }, { eleccionId: null });
    }
    return publico(this.porId(actual.id));
  }

  /** El administrador asigna una contraseña temporal; el operador deberá cambiarla al entrar. */
  restablecerContrasena(id, nueva) {
    const actual = this.porId(id);
    const { sal, hash } = hashContrasena(validarContrasena(nueva));
    this.bd.prepare('UPDATE operadores SET sal = ?, hash = ?, debe_cambiar = 1 WHERE id = ?').run(sal, hash, actual.id);
    this.bd.prepare('DELETE FROM sesiones WHERE operador_id = ?').run(actual.id);
    this.auditoria.registrar('WARN', 'Contrasena restablecida', { usuario: actual.usuario }, { eleccionId: null });
  }

  cambiarPropia(id, actual, nueva) {
    const op = this.porId(id);
    if (!this.credencialesValidas(op, actual)) throw new HttpError(400, 'La contraseña actual no es correcta', 'CREDENCIALES_INVALIDAS');
    if (actual === nueva) throw new HttpError(400, 'La nueva contraseña debe ser distinta', 'CONTRASENA_DEBIL');
    const { sal, hash } = hashContrasena(validarContrasena(nueva));
    this.bd.prepare('UPDATE operadores SET sal = ?, hash = ?, debe_cambiar = 0 WHERE id = ?').run(sal, hash, op.id);
    this.auditoria.registrar('INFO', 'Contrasena cambiada por su titular', { usuario: op.usuario }, { eleccionId: null });
  }

  credencialesValidas(fila, contrasena) {
    const { hash } = hashContrasena(String(contrasena ?? ''), fila ? fila.sal : Buffer.alloc(16));
    return Boolean(fila) && crypto.timingSafeEqual(hash, fila.hash);
  }

  /** Primera ejecución: crea el administrador de la plataforma. Devuelve la contraseña temporal si la generó. */
  asegurarAdministradorInicial() {
    if (this.bd.prepare('SELECT COUNT(*) n FROM operadores').get().n > 0) return null;
    const clave = process.env.SB_ADMIN_CLAVE || `${crypto.randomBytes(9).toString('base64url')}7a`;
    const { sal, hash } = hashContrasena(validarContrasena(clave));
    this.bd.prepare("INSERT INTO operadores (usuario, nombre, sal, hash, admin_plataforma, debe_cambiar, creado_en) VALUES ('admin', 'Administrador de la plataforma', ?, ?, 1, 1, ?)")
      .run(sal, hash, ahoraISO());
    this.auditoria.registrar('INFO', 'Administrador inicial de la plataforma creado', { usuario: 'admin' }, { eleccionId: null });
    return process.env.SB_ADMIN_CLAVE ? null : clave;
  }
}

module.exports = { ServicioOperadores, hashContrasena, validarContrasena, publicoOperador: publico };
