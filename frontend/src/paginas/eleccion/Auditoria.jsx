import { useMemo, useState } from 'react';
import { useApi } from '../../estado/sesion.jsx';
import { useEleccion } from '../../estado/eleccion.jsx';
import { useCarga } from '../../estado/useCarga.js';
import MensajeError from '../../componentes/MensajeError.jsx';
import Aviso from '../../componentes/Aviso.jsx';
import IndicadoresVerificacion from '../../componentes/auditoria/IndicadoresVerificacion.jsx';
import FiltroBitacora, { filtrarEntradas } from '../../componentes/auditoria/FiltroBitacora.jsx';

const valor = (v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v));
const detalle = (contexto) => Object.entries(contexto || {}).map(([k, v]) => `${k}: ${valor(v)}`).join(' · ');
const fechaHora = (ts) => { const d = new Date(ts); return Number.isNaN(d.getTime()) ? String(ts ?? '') : d.toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'medium' }); };

/** Bitácora encadenada de la elección: quién hizo qué y cuándo. Solo lectura; la base no admite cambios ni borrados. */
export default function Auditoria() {
  const api = useApi();
  const { eleccion } = useEleccion();
  const [limite, setLimite] = useState(100);
  const [nivel, setNivel] = useState('');
  const [texto, setTexto] = useState('');
  const carga = useCarga(() => api.auditoria(eleccion.id, limite), [api, eleccion.id, limite]);
  const datos = carga.datos;
  const entradas = useMemo(() => datos?.entradas ?? [], [datos]);
  const niveles = useMemo(() => [...new Set(entradas.map((e) => e.nivel))].sort(), [entradas]);
  const visibles = useMemo(() => filtrarEntradas(entradas, { nivel, texto }), [entradas, nivel, texto]);

  return (
    <div className="cuerpo">
      <div className="fila"><button type="button" className="boton" onClick={carga.recargar} disabled={carga.cargando}>{carga.cargando ? 'Verificando…' : 'Verificar de nuevo'}</button></div>
      <MensajeError respuesta={carga.fallo} porDefecto="No se pudo cargar la auditoría" />
      {datos && (
        <>
          <IndicadoresVerificacion integra={datos.integra} total={datos.total} mostradas={entradas.length} />
          <Aviso tipo="info">
            Cada evento guarda la huella SHA-256 del anterior: si alguien alterara o borrara una entrada en la base, la verificación fallaría.
            Además la base rechaza cualquier modificación o borrado de la bitácora. Los eventos de voto registran la mesa y la hora, nunca la persona ni la opción.
          </Aviso>
          <section className="panel" aria-labelledby="titulo-bitacora">
            <h2 id="titulo-bitacora">Bitácora</h2>
            <FiltroBitacora niveles={niveles} nivel={nivel} onNivel={setNivel} texto={texto} onTexto={setTexto}
              limite={limite} onLimite={setLimite} recibidas={entradas.length} visibles={visibles.length} deshabilitado={carga.cargando} />
            <div className="tabla-scroll">
              <table className="tabla-bitacora">
                <caption className="sr-only">Entradas de la auditoría, de la más reciente a la más antigua</caption>
                <thead><tr><th>Fecha y hora</th><th>Nivel</th><th>Evento</th><th>Actor</th><th>Detalle</th><th>Huella</th></tr></thead>
                <tbody>
                  {visibles.map((e) => (
                    <tr key={e.id}>
                      <td>{fechaHora(e.timestamp)}</td>
                      <td><span className={`nivel nivel-${String(e.nivel).toLowerCase().replace('auditoria_voto', 'info')}`}>{e.nivel}</span></td>
                      <td>{e.mensaje}</td>
                      <td>{e.actor ?? '—'}</td>
                      <td className="detalle">{detalle(e.contexto)}</td>
                      <td className="huella-celda" title={e.hash}>{String(e.hash).slice(0, 8)}</td>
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
