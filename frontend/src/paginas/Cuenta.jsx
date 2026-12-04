import { useState } from 'react';
import { useSesion } from '../estado/sesion.jsx';
import { describirError } from '../api/errores.js';
import { etiquetaDeRol } from '../contexto.js';
import Aviso from '../componentes/Aviso.jsx';
import EncabezadoPagina from '../componentes/marco/EncabezadoPagina.jsx';

/** Mi cuenta: datos de la sesión y cambio de contraseña (obligatorio con una contraseña temporal). */
export default function Cuenta({ obligatorio = false }) {
  const { api, sesion, consultar, cerrar } = useSesion();
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [repetida, setRepetida] = useState('');
  const [error, setError] = useState('');
  const [exito, setExito] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function guardar(e) {
    e.preventDefault();
    setError(''); setExito('');
    if (nueva !== repetida) { setError('Las contraseñas nuevas no coinciden.'); return; }
    setEnviando(true);
    const r = await api.cambiarContrasena(actual, nueva);
    setEnviando(false);
    if (!r.ok) { setError(describirError(r, 'No se pudo cambiar la contraseña').mensaje); return; }
    setActual(''); setNueva(''); setRepetida('');
    setExito('Contraseña actualizada.');
    await consultar();
  }

  return (
    <section className="pagina" aria-labelledby="titulo-cuenta">
      <EncabezadoPagina id="titulo-cuenta" titulo={obligatorio ? 'Cambia tu contraseña temporal' : 'Mi cuenta'}
        descripcion={obligatorio ? 'Tu cuenta tiene una contraseña temporal asignada por el administrador. Debes cambiarla antes de continuar.' : 'Datos de tu sesión de operador.'} />
      <div className="cuerpo">
        <div className="columnas">
          <section className="panel columna-principal" aria-labelledby="titulo-contrasena">
            <h2 id="titulo-contrasena">Cambiar contraseña</h2>
            <form className="campos" onSubmit={guardar}>
              <label className="campo"><span>Contraseña actual</span>
                <input type="password" autoComplete="current-password" value={actual} onChange={(e) => setActual(e.target.value)} required /></label>
              <label className="campo"><span>Nueva contraseña</span>
                <input type="password" autoComplete="new-password" value={nueva} onChange={(e) => setNueva(e.target.value)} required minLength={10} />
                <small>Mínimo 10 caracteres, con letras y números.</small></label>
              <label className="campo"><span>Repite la nueva contraseña</span>
                <input type="password" autoComplete="new-password" value={repetida} onChange={(e) => setRepetida(e.target.value)} required /></label>
              {error && <Aviso tipo="error">{error}</Aviso>}
              {exito && <Aviso tipo="exito">{exito}</Aviso>}
              <div className="fila">
                <button type="submit" className="boton" disabled={enviando}>{enviando ? 'Guardando…' : 'Cambiar contraseña'}</button>
                {obligatorio && <button type="button" className="boton boton-secundario" onClick={cerrar}>Cerrar sesión</button>}
              </div>
            </form>
          </section>
          <aside className="panel columna-lateral" aria-labelledby="titulo-datos-cuenta">
            <h2 id="titulo-datos-cuenta">Tu cuenta</h2>
            <dl className="resumen">
              <div><dt>Usuario</dt><dd>{sesion.usuario}</dd></div>
              <div><dt>Nombre</dt><dd>{sesion.nombre}</dd></div>
              <div><dt>Tipo</dt><dd>{etiquetaDeRol(sesion.rol)}</dd></div>
            </dl>
            <p className="nota">Tus roles (administrador electoral, auditor o jurado) dependen de cada elección: los asigna su administrador.</p>
          </aside>
        </div>
      </div>
    </section>
  );
}
