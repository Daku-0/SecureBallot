/**
 * Sesiones de operadores PERSISTENTES (tabla sesiones): sobreviven a un reinicio del servidor.
 *  - Cookie HttpOnly + SameSite=Strict con un token aleatorio; en la base solo se guarda su SHA-256.
 *  - Token anti-CSRF por sesión para toda petición que modifica.
 *  - Vencimiento absoluto (8 h) y por inactividad (30 min).
 *  - Límite de intentos fallidos por usuario (5 en 10 min).
 */
const crypto = require('crypto');

const COOKIE = 'sb_sesion';
const DURACION_MS = 8 * 60 * 60 * 1000;
const INACTIVIDAD_MS = 30 * 60 * 1000;
const VENTANA_INTENTOS_MS = 10 * 60 * 1000;
const MAX_INTENTOS = 5;

const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

function leerCookie(req, nombre) {
  for (const parte of (req.headers.cookie || '').split(';')) {
    const i = parte.indexOf('=');
    if (i > 0 && parte.slice(0, i).trim() === nombre) return parte.slice(i + 1).trim();
  }
  return null;
}

class AlmacenSesiones {
  constructor(bd, operadores, { ahora = () => Date.now() } = {}) {
    this.bd = bd;
    this.operadores = operadores;
    this.ahora = ahora;
  }

  iniciar(usuario, contrasena) {
    const ahora = this.ahora();
    this.bd.prepare('DELETE FROM intentos_acceso WHERE en < ?').run(ahora - VENTANA_INTENTOS_MS);
    const fallos = this.bd.prepare('SELECT COUNT(*) n FROM intentos_acceso WHERE usuario = ?').get(usuario).n;
    if (fallos >= MAX_INTENTOS) return { ok: false, codigo: 'SESION_LIMITE' };
    const fila = this.bd.prepare('SELECT * FROM operadores WHERE usuario = ?').get(usuario);
    // Se calcula el hash aunque la cuenta no exista: el tiempo no revela qué usuarios existen
    const valida = this.operadores.credencialesValidas(fila, contrasena);
    if (!valida || fila.activo !== 1) {
      this.bd.prepare('INSERT INTO intentos_acceso (usuario, en) VALUES (?, ?)').run(usuario, ahora);
      return { ok: false, codigo: 'CREDENCIALES_INVALIDAS' };
    }
    this.bd.prepare('DELETE FROM intentos_acceso WHERE usuario = ?').run(usuario);
    this.bd.prepare('DELETE FROM sesiones WHERE expira_en < ?').run(ahora);
    const token = crypto.randomBytes(32).toString('base64url');
    const csrf = crypto.randomBytes(24).toString('base64url');
    this.bd.prepare('INSERT INTO sesiones (id_hash, operador_id, csrf, creada_en, expira_en, ultimo_uso) VALUES (?, ?, ?, ?, ?, ?)')
      .run(sha(token), fila.id, csrf, ahora, ahora + DURACION_MS, ahora);
    return { ok: true, token, sesion: this.#armar(fila, { csrf, expira_en: ahora + DURACION_MS }) };
  }

  #armar(op, s) {
    return {
      operadorId: op.id, usuario: op.usuario, nombre: op.nombre, adminPlataforma: op.admin_plataforma === 1,
      debeCambiarContrasena: op.debe_cambiar === 1, csrf: s.csrf, expiraEn: s.expira_en, idHash: s.id_hash,
    };
  }

  /** Sesión vigente de la petición (renueva la inactividad). `invalida`: había cookie pero ya no sirve. */
  deLaPeticion(req) {
    const token = leerCookie(req, COOKIE);
    if (!token) return { sesion: null, invalida: false };
    const ahora = this.ahora();
    const s = this.bd.prepare('SELECT * FROM sesiones WHERE id_hash = ?').get(sha(token));
    const op = s && this.bd.prepare('SELECT * FROM operadores WHERE id = ?').get(s.operador_id);
    if (!s || !op || op.activo !== 1 || ahora >= s.expira_en || ahora - s.ultimo_uso >= INACTIVIDAD_MS) {
      if (s) this.bd.prepare('DELETE FROM sesiones WHERE id_hash = ?').run(s.id_hash);
      return { sesion: null, invalida: true };
    }
    this.bd.prepare('UPDATE sesiones SET ultimo_uso = ? WHERE id_hash = ?').run(ahora, s.id_hash);
    return { sesion: this.#armar(op, s), invalida: false };
  }

  csrfValido(sesion, token) {
    if (!sesion || typeof token !== 'string') return false;
    const a = Buffer.from(sesion.csrf); const b = Buffer.from(token);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  cerrar(idHash) { this.bd.prepare('DELETE FROM sesiones WHERE id_hash = ?').run(idHash); }
}

const cookieSesion = (token, maxAgeS) => `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeS}`;
const cookieBorrada = () => `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`;

function vistaSesion(sesion, modo) {
  if (!sesion) return { autenticado: false, usuario: null, rol: 'VOTANTE', modo };
  return {
    autenticado: true, usuario: sesion.usuario, nombre: sesion.nombre, adminPlataforma: sesion.adminPlataforma,
    rol: sesion.adminPlataforma ? 'ADMIN_PLATAFORMA' : 'OPERADOR',
    debeCambiarContrasena: sesion.debeCambiarContrasena,
    csrf: sesion.csrf, expiraEn: new Date(sesion.expiraEn).toISOString(), modo,
  };
}

module.exports = { AlmacenSesiones, cookieSesion, cookieBorrada, vistaSesion, DURACION_MS };
