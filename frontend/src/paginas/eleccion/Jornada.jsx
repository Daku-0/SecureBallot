import { useApi } from '../../estado/sesion.jsx';
import { useEleccion } from '../../estado/eleccion.jsx';
import { useCarga } from '../../estado/useCarga.js';
import { useOperacion } from '../../estado/useOperacion.js';
import Aviso from '../../componentes/Aviso.jsx';
import MensajeError from '../../componentes/MensajeError.jsx';
import ResultadoOperacion from '../../componentes/ResultadoOperacion.jsx';
import ConfirmarCierreMesa from '../../componentes/ConfirmarCierreMesa.jsx';
import Kpi from '../../componentes/marco/Kpi.jsx';

/**
 * Jornada electoral: participación (quién votó, nunca por quién) y estado de
 * cada mesa. El administrador puede cerrar mesas; los jurados cierran las suyas en «Mi mesa».
 */
export default function Jornada() {
  const api = useApi();
  const { eleccion, puede } = useEleccion();
  const p = useCarga(() => api.participacion(eleccion.id), [api, eleccion.id, eleccion.estado]);
  const op = useOperacion({ alTerminar: () => p.recargar() });
  const datos = p.datos;
  const admin = eleccion.misRoles.includes('ADMIN_ELECTORAL');
  return (
    <div className="cuerpo">
      {eleccion.estado === 'EN_CURSO' && <Aviso>La participación se actualiza con cada voto. No se muestran votos por mesa ni resultados parciales: los conteos solo se revelan en el escrutinio.</Aviso>}
      <MensajeError respuesta={p.fallo} porDefecto="No se pudo cargar la participación" />
      <ResultadoOperacion fallo={op.fallo} exito={op.exito} porDefecto="No se pudo cerrar la mesa" />
      {datos && (
        <>
          <dl className="kpis" aria-label="Participación">
            <Kpi etiqueta="Votantes habilitados" valor={datos.habilitados.toLocaleString('es-CO')} icono="jurados" />
            <Kpi etiqueta="Ya votaron" valor={datos.votaron.toLocaleString('es-CO')} icono="votar" tono="exito" />
            <Kpi etiqueta="Participación" valor={`${datos.porcentaje.toLocaleString('es-CO')} %`} icono="resultados" />
            <Kpi etiqueta="Por canal" valor={datos.porCanal.map((c) => `${c.canal === 'VIRTUAL' ? 'Virtual' : 'Presencial'}: ${c.n}`).join(' · ') || '—'} icono="movil" tono="neutro" />
          </dl>
          <section className="panel panel-tabla" aria-labelledby="titulo-mesas-jornada">
            <div className="panel-cabecera">
              <h2 id="titulo-mesas-jornada">Mesas</h2>
              <button type="button" className="boton boton-secundario boton-chico" onClick={() => p.recargar()}>Actualizar</button>
            </div>
            <div className="tabla-scroll">
              <table>
                <thead><tr><th>Mesa</th><th>Canal</th><th>Estado</th><th className="num">Votantes asignados</th><th className="num">Votaron aquí</th>{admin && puede('cerrarMesa') && <th>Acción</th>}</tr></thead>
                <tbody>
                  {datos.porMesa.map((m) => (
                    <tr key={m.id}>
                      <th scope="row">{m.nombre}</th>
                      <td>{m.canal === 'VIRTUAL' ? 'Virtual' : 'Presencial'}</td>
                      <td><span className={m.estado === 'ABIERTA' ? 'estado estado-abierta' : 'estado estado-cerrada'}>{m.estado === 'ABIERTA' ? 'Abierta' : 'Cerrada'}</span></td>
                      <td className="num">{m.canal === 'VIRTUAL' ? '—' : m.asignados}</td>
                      <td className="num">{m.votaron}</td>
                      {admin && puede('cerrarMesa') && (
                        <td>{m.estado === 'ABIERTA' && (
                          <ConfirmarCierreMesa mesa={m.nombre} virtual={m.canal === 'VIRTUAL'} ocupada={op.ocupada} enCurso={op.enCurso === `cerrar:${m.id}`}
                            onConfirmar={() => op.ejecutar(`cerrar:${m.id}`, () => api.cerrarMesa(eleccion.id, m.id))} />
                        )}</td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
