import { useParams, Link } from 'react-router-dom';
import { useApi } from '../../estado/sesion.jsx';
import { useCarga } from '../../estado/useCarga.js';
import { fechaHora } from '../../contexto.js';
import MensajeError from '../../componentes/MensajeError.jsx';
import TablasResultados from '../../componentes/resultados/TablasResultados.jsx';
import EncabezadoPagina from '../../componentes/marco/EncabezadoPagina.jsx';

/** Resultados publicados de una elección (sin actas por mesa). */
export default function ResultadoPublico() {
  const { id } = useParams();
  const api = useApi();
  const res = useCarga(() => api.resultadosPublicos(id), [api, id]);
  const r = res.datos;
  return (
    <section className="pagina" aria-labelledby="titulo-resultado-publico">
      <EncabezadoPagina id="titulo-resultado-publico" titulo={r ? r.eleccion : 'Resultados'}
        descripcion={r ? `Resultado definitivo publicado · escrutinio del ${fechaHora(r.generadoEn)} · huella ${r.huella.slice(0, 16)}…` : 'Resultados publicados.'} />
      <div className="cuerpo">
        <MensajeError respuesta={res.fallo} porDefecto="Los resultados de esta elección no están publicados" />
        {r && <TablasResultados r={r} />}
        <p><Link to="/consultar">Volver a la lista de elecciones</Link></p>
      </div>
    </section>
  );
}
