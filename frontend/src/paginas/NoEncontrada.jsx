import { Link } from 'react-router-dom';
import EncabezadoPagina from '../componentes/marco/EncabezadoPagina.jsx';
import Icono from '../componentes/marco/Iconos.jsx';

export default function NoEncontrada() {
  return (
    <section className="pagina" aria-labelledby="titulo-no-encontrada">
      <EncabezadoPagina id="titulo-no-encontrada" titulo="Página no encontrada" />
      <div className="cuerpo">
        <div className="panel vacio">
          <span className="vacio-icono"><Icono nombre="alerta" /></span>
          <p className="lead">La dirección no corresponde a ninguna sección de SecureBallot.</p>
          <Link className="boton" to="/">Ir al inicio</Link>
        </div>
      </div>
    </section>
  );
}
