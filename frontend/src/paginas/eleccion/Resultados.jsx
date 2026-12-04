import { useState } from 'react';
import { useApi } from '../../estado/sesion.jsx';
import { useEleccion } from '../../estado/eleccion.jsx';
import { useCarga } from '../../estado/useCarga.js';
import { useOperacion } from '../../estado/useOperacion.js';
import { fechaHora } from '../../contexto.js';
import Aviso from '../../componentes/Aviso.jsx';
import MensajeError from '../../componentes/MensajeError.jsx';
import ResultadoOperacion from '../../componentes/ResultadoOperacion.jsx';
import ConfirmarAccion from '../../componentes/ConfirmarAccion.jsx';
import TablasResultados from '../../componentes/resultados/TablasResultados.jsx';
import Icono from '../../componentes/marco/Iconos.jsx';

/** Escrutinio, actas por mesa, reporte y publicación. */
export default function Resultados() {
  const api = useApi();
  const { eleccion, puede } = useEleccion();
  const disponibles = puede('consultarResultados');
  const res = useCarga(() => (disponibles ? api.resultados(eleccion.id) : Promise.resolve({ ok: true, datos: null })), [api, eleccion.id, eleccion.estado, disponibles]);
  const op = useOperacion({ alTerminar: () => res.recargar() });
  const [opciones, setOpciones] = useState({ encabezado: true, firmante: '', marcaAgua: '', observaciones: '' });
  const [reporte, setReporte] = useState(null);
  const [errorReporte, setErrorReporte] = useState(null);
  const [telefono, setTelefono] = useState('');

  async function generar(e) {
    e.preventDefault(); setErrorReporte(null);
    const r = await api.reporte(eleccion.id, { ...opciones, observaciones: opciones.observaciones.split('\n').map((l) => l.trim()).filter(Boolean) });
    if (r.ok) setReporte(r.datos); else setErrorReporte(r);
  }
  function descargar() {
    const url = URL.createObjectURL(new Blob([reporte.texto], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = `reporte-${eleccion.id}.txt`; a.click(); URL.revokeObjectURL(url);
  }

  const r = res.datos;
  return (
    <div className="cuerpo">
      {eleccion.estado === 'CERRADA' && (
        <div className="panel">
          <p>La elección está cerrada. El escrutinio levanta un acta por mesa y consolida los resultados; el resultado queda guardado de forma inmutable.</p>
          <ConfirmarAccion operacion="iniciarEscrutinio" etiqueta="Realizar el escrutinio" confirmar="Sí, escrutar" enCursoTexto="Escrutando…" ocupada={op.ocupada} enCurso={op.enCurso === 'escrutinio'}
            explicacion="Se comparan votos, participación y comprobantes en cada mesa. Después no se puede repetir ni modificar." onConfirmar={() => op.ejecutar('escrutinio', () => api.transicion(eleccion.id, 'escrutinio'))} />
        </div>
      )}
      <ResultadoOperacion fallo={op.fallo} exito={op.exito} porDefecto="No se pudo completar la operación" />
      <MensajeError respuesta={res.fallo} porDefecto="No se pudieron cargar los resultados" />
      {r && (
        <>
          <section className={r.provisional ? 'franja-resultado franja-provisional' : 'franja-resultado franja-definitivo'} aria-label="Carácter del resultado">
            <div className="franja-texto">
              <span className="franja-icono" aria-hidden="true"><Icono nombre={r.provisional ? 'reloj' : 'check'} /></span>
              <div>
                <strong>{r.provisional ? 'Resultado provisional · en escrutinio' : 'Resultado definitivo · publicado'}</strong>
                <p>Escrutinio del {fechaHora(r.generadoEn)} · huella <code title={r.huella}>{r.huella.slice(0, 16)}…</code></p>
              </div>
            </div>
          </section>
          {!r.consistente && <Aviso tipo="error">Hay actas en las que no coinciden votos, participación y comprobantes. La publicación está bloqueada.</Aviso>}
          <TablasResultados r={r} />
          {r.actas && (
            <section className="panel panel-tabla" aria-labelledby="titulo-actas">
              <div className="panel-cabecera"><h2 id="titulo-actas">Actas por mesa</h2><span className="nota">Votos en urna, personas que votaron y comprobantes emitidos deben coincidir</span></div>
              <div className="tabla-scroll">
                <table>
                  <thead><tr><th>Mesa</th><th>Canal</th><th className="num">Votos</th><th className="num">Participación</th><th className="num">Comprobantes</th><th>Acta</th><th>Detalle</th></tr></thead>
                  <tbody>{r.actas.map((a) => (
                    <tr key={a.mesaId}>
                      <th scope="row">{a.mesa}</th><td>{a.canal === 'VIRTUAL' ? 'Virtual' : 'Presencial'}</td>
                      <td className="num">{a.votos}</td><td className="num">{a.participacion}</td><td className="num">{a.comprobantes}</td>
                      <td><span className={a.cuadra ? 'estado estado-abierta' : 'etiqueta-alerta'}>{a.cuadra ? 'Cuadra' : 'Con diferencias'}</span></td>
                      <td className="detalle">{a.resultados.map((x) => `${x.nombre}: ${x.votos}`).join(' · ') || '—'}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </section>
          )}
          <div className="columnas">
            <section className="panel columna-principal" aria-labelledby="titulo-reporte">
              <h2 id="titulo-reporte">Reporte</h2>
              <form className="campos" onSubmit={generar}>
                <label className="radio"><input type="checkbox" checked={opciones.encabezado} onChange={(e) => setOpciones({ ...opciones, encabezado: e.target.checked })} /> Encabezado institucional</label>
                <label className="campo"><span>Firmante (nombre en el pie; no es una firma digital)</span><input value={opciones.firmante} maxLength={80} onChange={(e) => setOpciones({ ...opciones, firmante: e.target.value })} /></label>
                <label className="campo"><span>Marca de agua</span><input value={opciones.marcaAgua} maxLength={30} placeholder="Ej. COPIA" onChange={(e) => setOpciones({ ...opciones, marcaAgua: e.target.value })} /></label>
                <label className="campo"><span>Observaciones (una por línea)</span><textarea rows={3} value={opciones.observaciones} onChange={(e) => setOpciones({ ...opciones, observaciones: e.target.value })} /></label>
                <button type="submit" className="boton" style={{ alignSelf: 'flex-start' }}>Generar reporte</button>
              </form>
              <MensajeError respuesta={errorReporte} porDefecto="No se pudo generar el reporte" />
              {reporte && (
                <div className="reporte">
                  <p className="nota">{reporte.descripcion}</p>
                  <pre aria-label="Texto del reporte">{reporte.texto}</pre>
                  <button type="button" className="boton boton-secundario" onClick={descargar}>Descargar .txt</button>
                </div>
              )}
            </section>
            {(puede('publicar') || puede('notificarResultados')) && (
              <aside className="panel columna-lateral" aria-labelledby="titulo-publicar">
                <h2 id="titulo-publicar">{puede('publicar') ? 'Publicar resultados' : 'Avisar resultados'}</h2>
                <label className="campo"><span>Aviso por SMS (opcional, transporte simulado)</span>
                  <input value={telefono} placeholder="+573001234567" maxLength={20} onChange={(e) => setTelefono(e.target.value)} />
                  <small>El mensaje llega al teléfono simulado de la sección pública.</small></label>
                {puede('publicar') ? (
                  <ConfirmarAccion operacion="publicar" etiqueta="Publicar resultados" confirmar="Sí, publicar" enCursoTexto="Publicando…" ocupada={op.ocupada} enCurso={op.enCurso === 'publicar'}
                    explicacion="La elección pasa a PUBLICADA y los resultados quedan visibles para todos. No se puede deshacer."
                    onConfirmar={() => op.ejecutar('publicar', () => api.transicion(eleccion.id, 'publicar', telefono ? { telefonoAviso: telefono } : {}))} />
                ) : (
                  <button type="button" className="boton" disabled={!telefono || op.ocupada} onClick={() => op.ejecutar('notificar', () => api.transicion(eleccion.id, 'notificar', { telefonoAviso: telefono }), { mensajeExito: 'Aviso enviado' })}>Enviar aviso</button>
                )}
              </aside>
            )}
          </div>
        </>
      )}
      {!r && !res.fallo && !res.cargando && eleccion.estado !== 'CERRADA' && <Aviso>Los resultados estarán disponibles después del escrutinio.</Aviso>}
    </div>
  );
}
