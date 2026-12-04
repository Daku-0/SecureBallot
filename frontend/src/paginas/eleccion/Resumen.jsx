import { Link, useNavigate } from 'react-router-dom';
import { useApi } from '../../estado/sesion.jsx';
import { useEleccion } from '../../estado/eleccion.jsx';
import { useOperacion } from '../../estado/useOperacion.js';
import { TIPOS_ELECCION, MODALIDADES, etiquetaDe, fechaHora } from '../../contexto.js';
import Aviso from '../../componentes/Aviso.jsx';
import ConfirmarAccion from '../../componentes/ConfirmarAccion.jsx';
import ConfirmarConJustificacion from '../../componentes/ConfirmarConJustificacion.jsx';
import LineaCicloVida from '../../componentes/LineaCicloVida.jsx';
import ResultadoOperacion from '../../componentes/ResultadoOperacion.jsx';
import Kpi from '../../componentes/marco/Kpi.jsx';

/** Qué toca hacer ahora (texto orientativo; las acciones las decide el servidor). */
function SiguientePaso({ e, puede }) {
  const ruta = (s) => `/elecciones/${e.id}/${s}`;
  switch (e.estado) {
    case 'BORRADOR': return <Aviso>Completa la configuración. Cuando la revisión no tenga errores, márcala como configurada.</Aviso>;
    case 'CONFIGURADA': return <Aviso>La configuración está lista. Podrás iniciarla a partir de la fecha de apertura ({fechaHora(e.fechaApertura)}). Cualquier cambio la devuelve a borrador.</Aviso>;
    case 'EN_CURSO': return <Aviso>Votación en curso hasta {fechaHora(e.fechaCierre)}. Los jurados cierran sus mesas; sigue la jornada en <Link to={ruta('jornada')}>Jornada</Link>. Con la última mesa, la elección se cierra sola.</Aviso>;
    case 'CERRADA': return <Aviso>Todas las mesas están cerradas. El administrador o el auditor deben realizar el escrutinio.</Aviso>;
    case 'EN_ESCRUTINIO': return <Aviso>Escrutinio realizado: revisa las actas en <Link to={ruta('resultados')}>Resultados</Link>.{puede('publicar') ? ' Si cuadran, publícalos.' : ''}</Aviso>;
    case 'PUBLICADA': return <Aviso tipo="exito">Resultados publicados: cualquiera puede consultarlos en la sección pública de resultados.</Aviso>;
    case 'CANCELADA': return <Aviso>La elección fue cancelada. Sus datos y su auditoría se conservan; solo puede archivarse.</Aviso>;
    default: return null;
  }
}

export default function Resumen() {
  const api = useApi();
  const navegar = useNavigate();
  const { eleccion: e, puede } = useEleccion();
  const { ejecutar, enCurso, ocupada, fallo, exito } = useOperacion();
  const t = e.totales;
  const accion = (nombre, mensaje, cuerpo) => () => ejecutar(nombre, () => api.transicion(e.id, nombre, cuerpo), { mensajeExito: mensaje });
  const conJustificacion = (nombre) => (j) => ejecutar(nombre, () => api.transicion(e.id, nombre, { justificacion: j }));
  async function duplicar() {
    const r = await ejecutar('duplicar', () => api.transicion(e.id, 'duplicar'));
    if (r.ok) navegar(`/elecciones/${r.datos.id}`);
  }
  const reglas = e.justificacion;

  return (
    <div className="cuerpo">
      {e.descripcion && <p className="lead">{e.descripcion}</p>}
      <dl className="kpis" aria-label="Resumen de la elección">
        <Kpi etiqueta="Mesas" valor={`${t.mesasPresenciales} presenciales${t.urnaVirtual ? ' + urna virtual' : ''}`} icono="mesa" />
        <Kpi etiqueta="Mesas cerradas" valor={`${t.mesasCerradas} / ${t.totalMesas}`} icono="urna" tono="neutro" />
        <Kpi etiqueta="Votantes habilitados" valor={t.votantes.toLocaleString('es-CO')} icono="jurados" />
        {t.participacion !== undefined
          ? <Kpi etiqueta="Participación" valor={`${t.participacion.toLocaleString('es-CO')}${t.votantes ? ` (${((t.participacion * 100) / t.votantes).toFixed(1)} %)` : ''}`} icono="votar" tono="exito" />
          : <Kpi etiqueta="Candidatos" valor={String(t.opciones)} icono="documento" />}
      </dl>
      <SiguientePaso e={e} puede={puede} />
      <div className="columnas">
        <div className="columna-principal">
          <section className="panel" aria-labelledby="titulo-datos">
            <h2 id="titulo-datos">Datos de la elección</h2>
            <dl className="resumen">
              <div><dt>Tipo</dt><dd>{etiquetaDe(TIPOS_ELECCION, e.tipo)}</dd></div>
              <div><dt>Modalidad</dt><dd>{etiquetaDe(MODALIDADES, e.modalidad)}</dd></div>
              <div><dt>Inscripción</dt><dd>{fechaHora(e.fechaInscripcion)}</dd></div>
              <div><dt>Preparación</dt><dd>{fechaHora(e.fechaPreparacion)}</dd></div>
              <div><dt>Apertura</dt><dd>{fechaHora(e.fechaApertura)}</dd></div>
              <div><dt>Cierre</dt><dd>{fechaHora(e.fechaCierre)}</dd></div>
              <div><dt>Candidatos</dt><dd>{t.opciones}</dd></div>
              <div><dt>Unidades</dt><dd>{t.unidades}</dd></div>
            </dl>
            <LineaCicloVida fase={e.estado} />
          </section>
          {e.revision && (
            <section className="panel" aria-labelledby="titulo-revision">
              <h2 id="titulo-revision">Revisión de la configuración</h2>
              {e.revision.errores.length === 0
                ? <Aviso tipo="exito">Sin errores: la elección puede {e.estado === 'BORRADOR' ? 'marcarse como configurada' : 'iniciarse en su fecha de apertura'}.</Aviso>
                : <ul className="lista-revision lista-errores">{e.revision.errores.map((x) => <li key={x}>{x}</li>)}</ul>}
              {e.revision.advertencias.length > 0 && (
                <><h3>Advertencias</h3><ul className="lista-revision">{e.revision.advertencias.map((x) => <li key={x}>{x}</li>)}</ul></>
              )}
            </section>
          )}
        </div>
        <aside className="columna-lateral">
          <section className="panel" aria-labelledby="titulo-acciones" aria-busy={ocupada}>
            <h2 id="titulo-acciones">Acciones disponibles</h2>
            <ResultadoOperacion fallo={fallo} exito={exito} porDefecto="No se pudo completar la operación" />
            <div className="acciones-ciclo">
              {puede('marcarConfigurada') && <button type="button" className="boton" disabled={ocupada} onClick={accion('configurar', 'Elección marcada como configurada')}>Marcar como configurada</button>}
              {puede('volverABorrador') && <button type="button" className="boton boton-secundario" disabled={ocupada} onClick={accion('borrador', 'Elección devuelta a borrador')}>Volver a borrador</button>}
              <ConfirmarAccion operacion="iniciar" etiqueta="Iniciar la elección" confirmar="Sí, iniciar" enCursoTexto="Iniciando…" ocupada={ocupada} enCurso={enCurso === 'iniciar'}
                explicacion="Se abre la votación. Candidatos, reglas, estructura y padrón quedan bloqueados: ya no se podrán modificar." onConfirmar={accion('iniciar', 'Elección iniciada')} />
              <ConfirmarAccion operacion="cerrarEleccion" etiqueta="Cerrar la elección" confirmar="Sí, cerrar" enCursoTexto="Cerrando…" ocupada={ocupada} enCurso={enCurso === 'cerrar'}
                explicacion="Solo es posible con todas las mesas cerradas o pasada la hora de cierre (en ese caso se cierran las que falten). No se puede reabrir." onConfirmar={accion('cerrar', 'Elección cerrada')} />
              <ConfirmarAccion operacion="iniciarEscrutinio" etiqueta="Realizar el escrutinio" confirmar="Sí, escrutar" enCursoTexto="Escrutando…" ocupada={ocupada} enCurso={enCurso === 'escrutinio'}
                explicacion="Se levanta un acta por mesa (votos, participación y comprobantes deben coincidir) y se guarda el consolidado de forma inmutable." onConfirmar={accion('escrutinio')} />
              {puede('publicar') && <p className="nota">La publicación se hace desde <Link to={`/elecciones/${e.id}/resultados`}>Resultados</Link>, tras revisar las actas.</p>}
              <ConfirmarConJustificacion operacion="cancelar" etiqueta="Cancelar la elección" confirmar="Sí, cancelar" enCursoTexto="Cancelando…" reglas={reglas}
                explicacion="La elección no podrá reanudarse. Sus datos y su auditoría se conservan." ocupada={ocupada} enCurso={enCurso === 'cancelar'} onConfirmar={conJustificacion('cancelar')} />
              <ConfirmarConJustificacion operacion="archivar" etiqueta="Archivar la elección" confirmar="Sí, archivar" enCursoTexto="Archivando…" reglas={reglas}
                explicacion="Queda archivada con sus resultados y su auditoría, en solo lectura." ocupada={ocupada} enCurso={enCurso === 'archivar'} onConfirmar={conJustificacion('archivar')} />
              {puede('duplicar') && <button type="button" className="boton boton-secundario" disabled={ocupada} onClick={duplicar}>Duplicar como borrador</button>}
            </div>
            {e.accionesPermitidas.length === 0 && <p className="nota">Con tus roles no hay acciones disponibles en este estado.</p>}
          </section>
        </aside>
      </div>
    </div>
  );
}
