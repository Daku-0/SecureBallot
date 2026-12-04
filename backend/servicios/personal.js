/**
 * Personal electoral por elección: administradores electorales, auditores y
 * jurados (por mesa). Las asignaciones son independientes en cada elección.
 *
 *  - Antes de iniciar: se asignan y se quitan libremente (queda en la auditoría).
 *  - Desde que se inicia: excepción definida. Solo el administrador, con
 *    justificación obligatoria; la asignación se RETIRA (queda en el historial
 *    con fecha y motivo), nunca se borra.
 *  - Independencia del auditor: no puede ser jurado ni administrador en la misma elección.
 */
const { HttpError } = require('../http-utils');
const { texto, enteroId, ahoraISO } = require('./comun');
const { exigir } = require('../dominio/permisos');
const { esEditable } = require('../dominio/ciclo-vida');
const { exigirJustificacion } = require('./elecciones');

const ROLES = ['ADMIN_ELECTORAL', 'AUDITOR', 'JURADO'];

class ServicioPersonal {
  constructor(bd, auditoria, elecciones) { this.bd = bd; this.auditoria = auditoria; this.elecciones = elecciones; }

  listar(eleccionId, { historial = false } = {}) {
    return this.bd.prepare(`SELECT a.*, o.usuario, o.nombre, o.activo, m.nombre AS mesa_nombre, ap.usuario AS asignada_por_usuario, rp.usuario AS retirada_por_usuario
      FROM asignaciones a JOIN operadores o ON o.id = a.operador_id LEFT JOIN mesas m ON m.id = a.mesa_id
      JOIN operadores ap ON ap.id = a.asignada_por LEFT JOIN operadores rp ON rp.id = a.retirada_por
      WHERE a.eleccion_id = ? ${historial ? '' : 'AND a.hasta IS NULL'} ORDER BY a.hasta IS NOT NULL, a.rol, m.nombre, o.nombre`).all(eleccionId)
      .map((a) => ({
        id: a.id, rol: a.rol, operadorId: a.operador_id, usuario: a.usuario, nombre: a.nombre, operadorActivo: a.activo === 1,
        mesaId: a.mesa_id, mesa: a.mesa_nombre, desde: a.desde, hasta: a.hasta, asignadaPor: a.asignada_por_usuario,
        retiradaPor: a.retirada_por_usuario, motivo: a.motivo, vigente: a.hasta === null,
      }));
  }

  asignar(id, { operadorId, rol, mesaId, justificacion }, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion, acciones } = this.elecciones.contextoOperador(id, identidad);
      exigir(acciones, 'gestionarPersonal', 'asignar personal');
      const j = esEditable(eleccion.estado) ? null : exigirJustificacion(justificacion);
      if (!ROLES.includes(rol)) throw new HttpError(400, 'Rol no válido', 'DATOS_INVALIDOS');
      const op = this.bd.prepare('SELECT * FROM operadores WHERE id = ?').get(enteroId(operadorId, 'Operador'));
      if (!op || op.activo !== 1) throw new HttpError(404, 'El operador no existe o está inactivo', 'OPERADOR_INEXISTENTE');
      let mesa = null;
      if (rol === 'JURADO') {
        mesa = this.bd.prepare('SELECT * FROM mesas WHERE id = ? AND eleccion_id = ?').get(enteroId(mesaId, 'Mesa'), eleccion.id);
        if (!mesa) throw new HttpError(404, 'La mesa no existe en esta elección', 'MESA_INEXISTENTE');
        if (mesa.canal !== 'PRESENCIAL') throw new HttpError(409, 'Los jurados se asignan a mesas presenciales', 'ASIGNACION_INVALIDA');
        if (mesa.estado !== 'ABIERTA') throw new HttpError(409, 'La mesa ya está cerrada', 'ASIGNACION_INVALIDA');
      }
      const vigentes = this.bd.prepare('SELECT rol FROM asignaciones WHERE eleccion_id = ? AND operador_id = ? AND hasta IS NULL').all(eleccion.id, op.id).map((f) => f.rol);
      const esAdmin = op.admin_plataforma === 1 || vigentes.includes('ADMIN_ELECTORAL');
      if (rol === 'AUDITOR' && (esAdmin || vigentes.includes('JURADO'))) {
        throw new HttpError(409, 'Un auditor no puede ser jurado ni administrador en la misma elección', 'CONFLICTO_DE_ROLES');
      }
      if (rol !== 'AUDITOR' && vigentes.includes('AUDITOR')) {
        throw new HttpError(409, 'Esta persona es auditora en esta elección: no puede ser jurado ni administradora', 'CONFLICTO_DE_ROLES');
      }
      try {
        this.bd.prepare('INSERT INTO asignaciones (eleccion_id, operador_id, rol, mesa_id, desde, asignada_por, motivo) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(eleccion.id, op.id, rol, mesa ? mesa.id : null, ahoraISO(), identidad.operadorId, j);
      } catch (e) {
        if (/UNIQUE constraint failed/.test(e.message)) throw new HttpError(409, 'Esa asignación ya existe', 'ASIGNACION_DUPLICADA');
        throw e;
      }
      this.auditoria.registrar(j ? 'WARN' : 'INFO', 'Personal asignado', { usuario: op.usuario, rol, mesa: mesa?.nombre ?? null, justificacion: j, excepcion: Boolean(j) });
    });
  }

  retirar(id, asignacionId, { justificacion } = {}, identidad) {
    return this.bd.transaccion(() => {
      const { eleccion, acciones } = this.elecciones.contextoOperador(id, identidad);
      exigir(acciones, 'gestionarPersonal', 'retirar personal');
      const a = this.bd.prepare(`SELECT a.*, o.usuario, m.nombre mesa FROM asignaciones a JOIN operadores o ON o.id = a.operador_id
        LEFT JOIN mesas m ON m.id = a.mesa_id WHERE a.id = ? AND a.eleccion_id = ?`).get(enteroId(asignacionId, 'Asignación'), eleccion.id);
      if (!a || a.hasta) throw new HttpError(404, 'La asignación no existe o ya fue retirada', 'ASIGNACION_INEXISTENTE');
      if (a.operador_id === identidad.operadorId && a.rol === 'ADMIN_ELECTORAL' && !identidad.adminPlataforma) {
        throw new HttpError(409, 'No puedes retirarte a ti mismo como administrador electoral', 'OPERACION_NO_PERMITIDA');
      }
      if (esEditable(eleccion.estado)) {
        this.bd.prepare('DELETE FROM asignaciones WHERE id = ?').run(a.id);
        this.auditoria.registrar('INFO', 'Personal retirado', { usuario: a.usuario, rol: a.rol, mesa: a.mesa });
      } else {
        const j = exigirJustificacion(justificacion);
        this.bd.prepare('UPDATE asignaciones SET hasta = ?, retirada_por = ?, motivo = ? WHERE id = ?').run(ahoraISO(), identidad.operadorId, texto(j, 500), a.id);
        this.auditoria.registrar('WARN', 'Personal retirado', { usuario: a.usuario, rol: a.rol, mesa: a.mesa, justificacion: j, excepcion: true });
      }
    });
  }
}

module.exports = { ServicioPersonal, ROLES };
