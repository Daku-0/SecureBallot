import { useSesion } from '../estado/sesion.jsx';
import Aviso from './Aviso.jsx';
import VerificacionSesion from './VerificacionSesion.jsx';
import EncabezadoPagina from './marco/EncabezadoPagina.jsx';
import Icono from './marco/Iconos.jsx';

/**
 * Protege una vista de operadores. No redirige: explica qué hace falta y, al
 * iniciar sesión, la misma dirección muestra la vista. El servidor vuelve a
 * autorizar cada operación.
 */
export default function VistaProtegida({ titulo, soloAdminPlataforma = false, children }) {
  const { sesion, cargando } = useSesion();
  if (sesion.autenticado && (!soloAdminPlataforma || sesion.adminPlataforma)) return children;
  if (cargando) return <VerificacionSesion />;
  return (
    <section className="pagina" aria-labelledby="titulo-protegida">
      <EncabezadoPagina id="titulo-protegida" titulo={titulo} descripcion="Sección reservada a operadores." />
      <div className="cuerpo">
        <div className="panel vacio">
          <span className="vacio-icono"><Icono nombre="candado" /></span>
          <Aviso tipo="error">
            {sesion.autenticado
              ? <strong>Esta sección es solo para el administrador de la plataforma.</strong>
              : <><strong>Debes iniciar sesión como operador para ver esta sección.</strong> Usa «Acceso de operadores».</>}
          </Aviso>
        </div>
      </div>
    </section>
  );
}
