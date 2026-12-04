import { Link } from 'react-router-dom';
import { useApi } from '../../estado/sesion.jsx';
import { useCarga } from '../../estado/useCarga.js';
import { MODALIDADES, etiquetaDe, fechaHora } from '../../contexto.js';
import MensajeError from '../../componentes/MensajeError.jsx';
import Bienvenida from '../../componentes/voto/Bienvenida.jsx';
import Icono from '../../componentes/marco/Iconos.jsx';

/** Elecciones en curso en las que se puede votar. */
export default function ElegirEleccion() {
  const api = useApi();
  const lista = useCarga(() => api.eleccionesPublicas(), [api]);
  const enCurso = (lista.datos?.elecciones ?? []).filter((e) => e.estado === 'EN_CURSO');
  return (
    <section className="pagina" aria-labelledby="titulo-elegir">
      <Bienvenida enCurso={lista.cargando ? null : enCurso.length} onIniciar={() => document.getElementById('lista-elecciones')?.scrollIntoView({ behavior: 'smooth' })} />
      <div className="cuerpo" id="lista-elecciones">
        <p className="lead">Elige la elección en la que vas a votar. El voto virtual se confirma con un código enviado a tu teléfono registrado; el presencial lo habilita el jurado de tu mesa.</p>
        <MensajeError respuesta={lista.fallo} porDefecto="No se pudieron cargar las elecciones" />
        {!lista.cargando && enCurso.length === 0 && (
          <div className="panel vacio">
            <span className="vacio-icono"><Icono nombre="urna" /></span>
            <h2>No hay elecciones recibiendo votos en este momento</h2>
            <p className="nota">Consulta los resultados publicados en <Link to="/consultar">Resultados</Link>.</p>
          </div>
        )}
        <div className="columnas">
          {enCurso.map((e) => (
            <section key={e.id} className="panel" style={{ flex: '1 1 320px' }} aria-labelledby={`e-${e.id}`}>
              <span className="chip chip-activo" style={{ alignSelf: 'flex-start' }}><span className="chip-punto" aria-hidden="true" />Votación abierta</span>
              <h2 id={`e-${e.id}`}>{e.nombre}</h2>
              {e.descripcion && <p className="nota">{e.descripcion}</p>}
              <dl className="resumen">
                <div><dt>Modalidad</dt><dd>{etiquetaDe(MODALIDADES, e.modalidad)}</dd></div>
                <div><dt>Cierra</dt><dd>{fechaHora(e.fechaCierre)}</dd></div>
              </dl>
              {e.modalidad !== 'PRESENCIAL'
                ? <Link className="boton boton-grande" to={`/votar/${e.id}`}>Votar en línea <Icono nombre="flecha" /></Link>
                : <p className="nota">Esta elección es solo presencial: acércate a tu mesa; el jurado habilita tu voto.</p>}
            </section>
          ))}
        </div>
      </div>
    </section>
  );
}
