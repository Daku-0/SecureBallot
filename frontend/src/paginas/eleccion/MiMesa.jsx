import { Link } from 'react-router-dom';
import { useApi } from '../../estado/sesion.jsx';
import { useEleccion } from '../../estado/eleccion.jsx';
import { useOperacion } from '../../estado/useOperacion.js';
import { estadoLegible } from '../../contexto.js';
import Aviso from '../../componentes/Aviso.jsx';
import ResultadoOperacion from '../../componentes/ResultadoOperacion.jsx';
import ConfirmarCierreMesa from '../../componentes/ConfirmarCierreMesa.jsx';
import Icono from '../../componentes/marco/Iconos.jsx';

/** Mesas asignadas al jurado en esta elección (las calcula el servidor con sus asignaciones vigentes). */
export default function MiMesa() {
  const api = useApi();
  const { eleccion, misMesas, puede } = useEleccion();
  const { ejecutar, enCurso, ocupada, fallo, exito } = useOperacion();
  return (
    <div className="cuerpo">
      {eleccion.estado !== 'EN_CURSO' && <Aviso>La elección está {estadoLegible(eleccion.estado).toLowerCase()}: {['BORRADOR', 'CONFIGURADA'].includes(eleccion.estado) ? 'aún no se reciben votos.' : 'ya no se reciben votos.'}</Aviso>}
      <ResultadoOperacion fallo={fallo} exito={exito} porDefecto="No se pudo cerrar la mesa" />
      {misMesas.length === 0 && <Aviso>No tienes mesas asignadas en esta elección.</Aviso>}
      <div className="columnas">
        {misMesas.map((m) => (
          <section key={m.id} className="panel" style={{ flex: '1 1 320px' }} aria-labelledby={`mesa-${m.id}`}>
            <div className="respaldo-cabecera">
              <span className="kpi-icono" aria-hidden="true"><Icono nombre="mesa" /></span>
              <div><h2 id={`mesa-${m.id}`}>{m.nombre}</h2><span className={m.estado === 'ABIERTA' ? 'estado estado-abierta' : 'estado estado-cerrada'}>{m.estado === 'ABIERTA' ? 'Abierta' : 'Cerrada'}</span></div>
            </div>
            <p className="nota">Verifica en persona la identidad del votante con su documento antes de habilitar el voto. La habilitación queda en la auditoría sin el contenido del voto.</p>
            {m.estado === 'ABIERTA' && puede('votarPresencial') && (
              <div className="acciones-panel"><Link className="boton boton-grande" to={`/elecciones/${eleccion.id}/votar?mesa=${m.id}`}>Habilitar voto</Link></div>
            )}
            {m.estado === 'ABIERTA' && (
              <ConfirmarCierreMesa mesa={m.nombre} etiqueta="Cerrar la mesa" ocupada={ocupada} enCurso={enCurso === `cerrar:${m.id}`}
                onConfirmar={() => ejecutar(`cerrar:${m.id}`, () => api.cerrarMesa(eleccion.id, m.id))} />
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
