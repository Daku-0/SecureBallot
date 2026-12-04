import { Link } from 'react-router-dom';
import { useApi } from '../../estado/sesion.jsx';
import { useCarga } from '../../estado/useCarga.js';
import { TONO_ESTADO, estadoLegible, fechaHora } from '../../contexto.js';
import MensajeError from '../../componentes/MensajeError.jsx';
import EncabezadoPagina from '../../componentes/marco/EncabezadoPagina.jsx';

/** Elecciones iniciadas y su estado; los resultados se ven cuando están publicados. */
export default function ConsultaPublica() {
  const api = useApi();
  const lista = useCarga(() => api.eleccionesPublicas(), [api]);
  const elecciones = lista.datos?.elecciones ?? [];
  return (
    <section className="pagina" aria-labelledby="titulo-consulta">
      <EncabezadoPagina id="titulo-consulta" titulo="Resultados" descripcion="Estado de las elecciones. Los resultados se muestran cuando la elección ha sido escrutada y publicada." />
      <div className="cuerpo">
        <MensajeError respuesta={lista.fallo} porDefecto="No se pudieron cargar las elecciones" />
        <section className="panel panel-tabla">
          <div className="tabla-scroll">
            <table>
              <thead><tr><th>Elección</th><th>Estado</th><th>Apertura</th><th>Cierre</th><th>Resultados</th></tr></thead>
              <tbody>
                {elecciones.map((e) => (
                  <tr key={e.id}>
                    <th scope="row">{e.nombre}</th>
                    <td><span className={`chip chip-${TONO_ESTADO[e.estado]}`}><span className="chip-punto" aria-hidden="true" />{estadoLegible(e.estado)}</span></td>
                    <td>{fechaHora(e.fechaApertura)}</td><td>{fechaHora(e.fechaCierre)}</td>
                    <td>{e.estado === 'PUBLICADA' ? <Link to={`/consultar/${e.id}`}>Ver resultados</Link> : <span className="nota">Aún no publicados</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!lista.cargando && elecciones.length === 0 && <p className="nota" style={{ padding: 24 }}>No hay elecciones iniciadas.</p>}
        </section>
      </div>
    </section>
  );
}
