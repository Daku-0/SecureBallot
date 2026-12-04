import { useState } from 'react';
import { useApi, useSesion } from '../estado/sesion.jsx';
import { useCarga } from '../estado/useCarga.js';
import { describirError } from '../api/errores.js';
import { fechaHora } from '../contexto.js';
import Aviso from '../componentes/Aviso.jsx';
import MensajeError from '../componentes/MensajeError.jsx';
import EncabezadoPagina from '../componentes/marco/EncabezadoPagina.jsx';

const VACIO = { usuario: '', nombre: '', contrasena: '', adminPlataforma: false };

/** Cuentas de operadores (solo el administrador de la plataforma) y auditoría de la plataforma. */
export default function Operadores() {
  const api = useApi();
  const { sesion } = useSesion();
  const [busqueda, setBusqueda] = useState('');
  const lista = useCarga(() => api.operadores(busqueda), [api, busqueda]);
  const auditoria = useCarga(() => api.auditoriaPlataforma(50), [api]);
  const [nuevo, setNuevo] = useState(VACIO);
  const [mensaje, setMensaje] = useState(null);
  const [restableciendo, setRestableciendo] = useState(null);
  const [temporal, setTemporal] = useState('');

  async function ejecutar(promesa, exito) {
    const r = await promesa;
    setMensaje(r.ok ? { tipo: 'exito', texto: r.mensaje || exito } : { tipo: 'error', texto: describirError(r).mensaje });
    if (r.ok) { lista.recargar(); auditoria.recargar(); }
    return r;
  }

  async function crear(e) {
    e.preventDefault();
    const r = await ejecutar(api.crearOperador(nuevo), 'Operador creado');
    if (r.ok) setNuevo(VACIO);
  }

  async function restablecer(e) {
    e.preventDefault();
    const r = await ejecutar(api.restablecerContrasena(restableciendo.id, temporal), 'Contraseña temporal asignada');
    if (r.ok) { setRestableciendo(null); setTemporal(''); }
  }

  const operadores = lista.datos?.operadores ?? [];
  return (
    <section className="pagina" aria-labelledby="titulo-operadores">
      <EncabezadoPagina id="titulo-operadores" titulo="Operadores"
        descripcion="Cuentas de las personas que operan las elecciones. Sus roles (administrador electoral, auditor, jurado) se asignan en cada elección." />
      <div className="cuerpo">
        {mensaje && <Aviso tipo={mensaje.tipo}>{mensaje.texto}</Aviso>}
        <div className="columnas">
          <section className="panel panel-tabla columna-principal" aria-labelledby="titulo-lista-operadores">
            <div className="panel-cabecera">
              <h2 id="titulo-lista-operadores">Cuentas ({operadores.length})</h2>
              <input type="search" aria-label="Buscar operador" placeholder="Buscar por usuario o nombre" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
            </div>
            <MensajeError respuesta={lista.fallo} porDefecto="No se pudieron cargar los operadores" />
            <div className="tabla-scroll">
              <table>
                <thead><tr><th>Usuario</th><th>Nombre</th><th>Tipo</th><th>Estado</th><th>Acciones</th></tr></thead>
                <tbody>
                  {operadores.map((o) => (
                    <tr key={o.id}>
                      <th scope="row"><code>{o.usuario}</code></th>
                      <td>{o.nombre}{o.debeCambiarContrasena && <div><small className="nota">Contraseña temporal pendiente de cambio</small></div>}</td>
                      <td>{o.adminPlataforma ? 'Administrador de la plataforma' : 'Operador'}</td>
                      <td><span className={o.activo ? 'estado estado-abierta' : 'estado estado-cerrada'}>{o.activo ? 'Activa' : 'Inactiva'}</span></td>
                      <td>
                        <div className="fila">
                          {o.usuario !== sesion.usuario && (
                            <button type="button" className="boton boton-secundario boton-chico" onClick={() => ejecutar(api.actualizarOperador(o.id, { activo: !o.activo }), 'Operador actualizado')}>
                              {o.activo ? 'Desactivar' : 'Activar'}
                            </button>
                          )}
                          {o.usuario !== sesion.usuario && (
                            <button type="button" className="boton boton-secundario boton-chico" onClick={() => ejecutar(api.actualizarOperador(o.id, { adminPlataforma: !o.adminPlataforma }), 'Operador actualizado')}>
                              {o.adminPlataforma ? 'Quitar administración' : 'Hacer administrador'}
                            </button>
                          )}
                          <button type="button" className="boton boton-secundario boton-chico" onClick={() => { setRestableciendo(o); setTemporal(''); }}>Contraseña temporal</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="columna-lateral">
            <section className="panel" aria-labelledby="titulo-nuevo-operador">
              <h2 id="titulo-nuevo-operador">Nueva cuenta</h2>
              <form className="campos" onSubmit={crear}>
                <label className="campo"><span>Usuario</span>
                  <input value={nuevo.usuario} maxLength={40} required onChange={(e) => setNuevo({ ...nuevo, usuario: e.target.value })} />
                  <small>Letras, números, punto o guion.</small></label>
                <label className="campo"><span>Nombre completo</span>
                  <input value={nuevo.nombre} maxLength={80} required onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} /></label>
                <label className="campo"><span>Contraseña temporal</span>
                  <input type="password" autoComplete="new-password" value={nuevo.contrasena} required minLength={10} onChange={(e) => setNuevo({ ...nuevo, contrasena: e.target.value })} />
                  <small>Mínimo 10 caracteres con letras y números. La persona deberá cambiarla al entrar.</small></label>
                <label className="radio"><input type="checkbox" checked={nuevo.adminPlataforma} onChange={(e) => setNuevo({ ...nuevo, adminPlataforma: e.target.checked })} /> Administrador de la plataforma</label>
                <button type="submit" className="boton">Crear cuenta</button>
              </form>
            </section>
            {restableciendo && (
              <section className="panel" aria-labelledby="titulo-restablecer">
                <h2 id="titulo-restablecer">Contraseña temporal para {restableciendo.usuario}</h2>
                <form className="campos" onSubmit={restablecer}>
                  <label className="campo"><span>Nueva contraseña temporal</span>
                    <input type="password" autoComplete="new-password" value={temporal} required minLength={10} onChange={(e) => setTemporal(e.target.value)} /></label>
                  <p className="nota">Se cerrarán sus sesiones abiertas y deberá cambiarla al entrar.</p>
                  <div className="fila">
                    <button type="submit" className="boton">Asignar</button>
                    <button type="button" className="boton boton-secundario" onClick={() => setRestableciendo(null)}>Cancelar</button>
                  </div>
                </form>
              </section>
            )}
          </div>
        </div>

        <section className="panel panel-tabla" aria-labelledby="titulo-auditoria-plataforma">
          <div className="panel-cabecera">
            <h2 id="titulo-auditoria-plataforma">Auditoría de la plataforma</h2>
            {auditoria.datos && <span className={auditoria.datos.integra ? 'chip chip-activo' : 'chip chip-peligro'}><span className="chip-punto" aria-hidden="true" />{auditoria.datos.integra ? `Cadena íntegra · ${auditoria.datos.total} entradas` : 'Cadena alterada'}</span>}
          </div>
          <div className="tabla-scroll">
            <table className="tabla-bitacora">
              <thead><tr><th>Fecha</th><th>Evento</th><th>Actor</th><th>Detalle</th></tr></thead>
              <tbody>
                {(auditoria.datos?.entradas ?? []).map((e) => (
                  <tr key={e.id}><td>{fechaHora(e.timestamp)}</td><td>{e.mensaje}</td><td>{e.actor ?? '—'}</td><td className="detalle">{Object.entries(e.contexto).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ')}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </section>
  );
}
