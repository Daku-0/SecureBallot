import { useState } from 'react';
import { useApi } from '../../estado/sesion.jsx';
import { describirError } from '../../api/errores.js';
import { fechaHora } from '../../contexto.js';
import Aviso from '../../componentes/Aviso.jsx';
import EncabezadoPagina from '../../componentes/marco/EncabezadoPagina.jsx';
import Icono from '../../componentes/marco/Iconos.jsx';

/**
 * Teléfono SIMULADO: es la única parte emulada de la plataforma (no hay proveedor
 * de SMS). El código lo genera, valida y vence el servidor; aquí solo se lee el
 * mensaje que "llegó" al número indicado.
 */
export default function TelefonoSimulado() {
  const api = useApi();
  const [telefono, setTelefono] = useState('');
  const [mensajes, setMensajes] = useState(null);
  const [error, setError] = useState('');
  async function ver(e) {
    e?.preventDefault(); setError('');
    const r = await api.buzonSimulado(telefono.trim());
    if (r.ok) setMensajes(r.datos.mensajes); else { setMensajes(null); setError(describirError(r).mensaje); }
  }
  return (
    <section className="pagina" aria-labelledby="titulo-telefono">
      <EncabezadoPagina id="titulo-telefono" titulo="Teléfono simulado" descripcion="Bandeja de SMS del transporte simulado. Escribe el teléfono registrado en el padrón para ver los mensajes recibidos en la última hora." />
      <div className="cuerpo">
        <Aviso>Simulación de transporte: el sistema genera, valida y hace vencer los códigos de verdad, pero no envía SMS reales porque no hay proveedor de mensajería.</Aviso>
        <section className="panel sms-demo">
          <form className="fila" onSubmit={ver}>
            <span className="kpi-icono" aria-hidden="true"><Icono nombre="movil" /></span>
            <input aria-label="Teléfono" inputMode="tel" value={telefono} placeholder="+573001234567" onChange={(e) => setTelefono(e.target.value.replace(/[^\d+]/g, '').slice(0, 16))} />
            <button type="submit" className="boton" disabled={!telefono}>Ver mensajes</button>
            {mensajes && <button type="button" className="boton boton-secundario" onClick={ver}>Actualizar</button>}
          </form>
          {error && <Aviso tipo="error">{error}</Aviso>}
          {mensajes && (mensajes.length === 0
            ? <p className="nota">Sin mensajes en la última hora.</p>
            : <ul className="lista-sms">{mensajes.map((m) => <li key={m.recibido}><small className="nota">{fechaHora(m.recibido)}</small><p>{m.texto}</p></li>)}</ul>)}
        </section>
      </div>
    </section>
  );
}
