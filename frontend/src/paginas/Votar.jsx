import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useApi } from '../estado/sesion.jsx';
import { useEleccion } from '../estado/eleccion.jsx';
import { useCarga } from '../estado/useCarga.js';
import { describirError } from '../api/errores.js';
import { mensajeDeRechazo } from '../api/rechazos-voto.js';
import { fechaHora } from '../contexto.js';
import Tarjeton from '../componentes/Tarjeton.jsx';
import Aviso from '../componentes/Aviso.jsx';
import MensajeError from '../componentes/MensajeError.jsx';
import PasosVoto from '../componentes/voto/PasosVoto.jsx';
import IdentificacionVirtual from '../componentes/voto/IdentificacionVirtual.jsx';
import ConfirmacionVoto from '../componentes/voto/ConfirmacionVoto.jsx';
import ComprobanteVoto, { BORRADO_PRESENCIAL_MS } from '../componentes/voto/ComprobanteVoto.jsx';
import EncabezadoPagina from '../componentes/marco/EncabezadoPagina.jsx';
import Icono from '../componentes/marco/Iconos.jsx';

const nuevoIdDispositivo = () => {
  try { return crypto.randomUUID(); } catch { return `web-${Math.random().toString(36).slice(2, 12)}`; }
};
const MENSAJE_INCIERTO = 'No sabemos si el voto se registró: no llegó la respuesta del servidor. No se reenviará automáticamente. '
  + 'Si al reintentar el sistema indica que ya hay un voto para este documento, el voto quedó registrado.';
const RE_DOCUMENTO = /^[A-Za-z0-9-]{4,20}$/;

/**
 * Emisión del voto.
 *  - presencial (dentro de /elecciones/:id): el jurado habilita el voto en UNA de sus mesas abiertas;
 *  - virtual (/votar/:id): el votante se identifica con un código enviado a su teléfono (transporte simulado).
 * Privacidad: la opción solo aparece en la revisión previa; el comprobante muestra el código anónimo.
 */
export default function Votar({ presencial = false }) {
  const api = useApi();
  const { id: idRuta } = useParams();
  const [busqueda] = useSearchParams();
  const contexto = useEleccion();
  const id = presencial ? contexto.id : idRuta;
  const publica = useCarga(() => (presencial ? Promise.resolve({ ok: true, datos: null }) : api.eleccionPublica(id)), [api, id, presencial]);
  const eleccion = presencial ? contexto.eleccion : publica.datos;

  const dispositivo = useRef(nuevoIdDispositivo());
  const [ronda, setRonda] = useState(0);
  const [mesaId, setMesaId] = useState(busqueda.get('mesa') || '');
  const [tarjeton, setTarjeton] = useState(null);
  const [errorCarga, setErrorCarga] = useState('');
  const [documento, setDocumento] = useState('');
  const [otp, setOtp] = useState('');
  const [envio, setEnvio] = useState(null);
  const [pidiendo, setPidiendo] = useState(false);
  const [seleccion, setSeleccion] = useState('');
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const enviandoRef = useRef(false);
  const [error, setError] = useState('');
  const [recibo, setRecibo] = useState(null);
  const documentoRef = useRef(null);

  const limpiar = useCallback(({ enfocar = false } = {}) => {
    setRecibo(null); setDocumento(''); setOtp(''); setEnvio(null); setSeleccion(''); setConfirmando(false); setError(''); setRonda((n) => n + 1);
    if (enfocar) setTimeout(() => documentoRef.current?.focus(), 0);
  }, []);
  useEffect(() => {
    if (!recibo || recibo.canal !== 'PRESENCIAL') return undefined;
    const t = setTimeout(() => limpiar(), BORRADO_PRESENCIAL_MS);
    return () => clearTimeout(t);
  }, [recibo, limpiar]);

  // Mesas del jurado abiertas (las calcula el servidor); el votante virtual usa la urna virtual
  const misMesasAbiertas = useMemo(() => (contexto.misMesas || []).filter((m) => m.estado === 'ABIERTA'), [contexto.misMesas]);
  useEffect(() => {
    if (!presencial) return;
    setMesaId((previa) => (misMesasAbiertas.some((m) => String(m.id) === String(previa)) ? previa : String(misMesasAbiertas[0]?.id ?? '')));
  }, [presencial, misMesasAbiertas]);
  const mesaDelTarjeton = presencial ? mesaId : eleccion?.urnaVirtual?.id;

  useEffect(() => {
    if (!mesaDelTarjeton || !eleccion || eleccion.estado !== 'EN_CURSO') { setTarjeton(null); return undefined; }
    let activo = true;
    api.tarjeton(id, mesaDelTarjeton).then((r) => {
      if (!activo) return;
      if (r.ok) { setTarjeton(r.datos); setErrorCarga(''); } else { setTarjeton(null); setErrorCarga(describirError(r, 'No se pudo cargar el tarjetón').mensaje); }
    });
    return () => { activo = false; };
  }, [api, id, mesaDelTarjeton, eleccion]);

  if (!eleccion) {
    return <section className="pagina"><div className="cuerpo"><MensajeError respuesta={publica.fallo} porDefecto="No se pudo cargar la elección" />{publica.cargando && <p className="nota">Cargando…</p>}</div></section>;
  }

  const canal = presencial ? 'PRESENCIAL' : 'VIRTUAL';
  const abierta = eleccion.estado === 'EN_CURSO';
  const documentoValido = RE_DOCUMENTO.test(documento);
  const identificado = presencial ? Boolean(mesaId) : /^\d{6}$/.test(otp);
  const puedeRevisar = abierta && documentoValido && identificado && Boolean(seleccion) && Boolean(tarjeton);
  const paso = recibo ? 4 : confirmando ? 3 : documentoValido && identificado ? 2 : 1;
  const nombreSeleccion = seleccion === 'VOTO_BLANCO' ? 'Voto en blanco' : tarjeton?.opciones.find((o) => String(o.codigo) === seleccion)?.nombre ?? '';
  const mesaNombre = presencial ? misMesasAbiertas.find((m) => String(m.id) === String(mesaId))?.nombre : 'la urna virtual';

  async function pedirCodigo() {
    if (pidiendo) return;
    setPidiendo(true); setError('');
    const r = await api.pedirCodigo(id, documento);
    setPidiendo(false);
    if (r.ok) setEnvio({ mensaje: r.mensaje || '', enviadoEn: Date.now(), venceEnMinutos: Number(r.datos?.venceEnMinutos) });
    else setError(describirError(r, 'No se pudo enviar el código').mensaje);
  }

  async function depositar() {
    if (enviandoRef.current) return;
    enviandoRef.current = true; setEnviando(true); setError('');
    let r;
    try {
      r = await api.votar(id, {
        canal: presencial ? 'presencial' : 'virtual', documento, opcion: seleccion,
        mesaId: presencial ? Number(mesaId) : undefined, otp: presencial ? undefined : otp, dispositivoId: dispositivo.current,
      });
    } finally { enviandoRef.current = false; setEnviando(false); }
    if (r.ok) {
      setRecibo({ codigo: r.datos?.comprobante ?? '', canal });
      setDocumento(''); setOtp(''); setEnvio(null); setSeleccion(''); setConfirmando(false);
      if (presencial) contexto.recargar();
      return;
    }
    setConfirmando(false);
    if (r.status === 0 || r.status >= 500) setError(MENSAJE_INCIERTO);
    else if (r.status === 422 && !r.codigo) setError(mensajeDeRechazo(r.mensaje, presencial ? 'presencial' : 'virtual'));
    else setError(describirError(r, 'No se pudo registrar el voto').mensaje);
  }

  if (recibo) {
    return <section className="pagina"><div className="cuerpo"><ComprobanteVoto codigo={recibo.codigo} canal={recibo.canal === 'PRESENCIAL' ? 'presencial' : 'virtual'} onTerminar={() => limpiar({ enfocar: true })} /></div></section>;
  }

  return (
    <section className="pagina pagina-votar" aria-labelledby="titulo-votar">
      <EncabezadoPagina id="titulo-votar" titulo={presencial ? 'Habilitar voto presencial' : `Votar: ${eleccion.nombre}`}
        descripcion={presencial ? 'Verifica en persona la identidad del votante y deja que marque el tarjetón. Una vez depositado, el voto no se puede cambiar.'
          : `Votación abierta hasta ${fechaHora(eleccion.fechaCierre)}. Tu voto cuenta: revísalo antes de depositarlo.`} />
      <div className="flujo">
        <PasosVoto paso={paso} />
        {!abierta && <Aviso>Esta elección no está recibiendo votos.</Aviso>}
        {!presencial && eleccion.modalidad === 'PRESENCIAL' && <Aviso>Esta elección es solo presencial: el voto lo habilita el jurado de tu mesa.</Aviso>}
        {!presencial && eleccion.urnaVirtual && !eleccion.urnaVirtual.abierta && <Aviso>La urna virtual ya está cerrada.</Aviso>}
        {eleccion.reglas?.condiciones && <Aviso tipo="info">{eleccion.reglas.condiciones}</Aviso>}
        <form key={ronda} className="votar" onSubmit={(e) => { e.preventDefault(); if (puedeRevisar) setConfirmando(true); }}>
          <div className="columnas">
            <div className="panel columna-principal">
              <div className="paso-titulo"><span className="paso-numero" aria-hidden="true">1</span><h2>{presencial ? 'Identifica al votante' : 'Identifícate'}</h2></div>
              {presencial && (
                <label className="campo"><span>Mesa</span>
                  <select value={mesaId} onChange={(e) => { setMesaId(e.target.value); setConfirmando(false); }} disabled={misMesasAbiertas.length <= 1}>
                    {misMesasAbiertas.length === 0 && <option value="">No tienes mesas abiertas</option>}
                    {misMesasAbiertas.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
                  </select></label>
              )}
              <div className="campo">
                <label htmlFor="documento"><span>Documento de identidad</span></label>
                <input id="documento" ref={documentoRef} autoComplete="off" value={documento} placeholder="Número de documento"
                  onChange={(e) => { setDocumento(e.target.value.replace(/[^A-Za-z0-9-]/g, '').slice(0, 20)); setConfirmando(false); if (envio || otp) { setEnvio(null); setOtp(''); } }} />
                {presencial && <small>Compara el documento físico con la persona antes de habilitar el voto. El servidor comprueba que esté en el padrón y que no haya votado.</small>}
              </div>
              {!presencial && (
                <IdentificacionVirtual documentoValido={documentoValido} otp={otp} onOtp={(v) => { setOtp(v); setConfirmando(false); }}
                  envio={envio} pidiendo={pidiendo} onPedirCodigo={pedirCodigo} />
              )}
            </div>
            <aside className="panel protege columna-lateral" aria-labelledby="titulo-protege">
              <h2 id="titulo-protege">Qué protege el voto</h2>
              <ul>
                <li><Icono nombre="check" />La opción elegida solo aparece en la revisión previa; el comprobante muestra un código anónimo.</li>
                <li><Icono nombre="candado" />El sistema guarda por separado QUIÉN votó y los conteos por mesa: no existe un registro que relacione a la persona con su opción.</li>
                <li><Icono nombre="reloj" />Los datos del voto en curso se borran al terminar; en la mesa, el comprobante desaparece en un minuto.</li>
                <li><Icono nombre="info" />Con el comprobante puedes verificar después, en «Verificar comprobante», que tu voto se depositó.</li>
              </ul>
            </aside>
          </div>
          <div className="panel">
            <div className="paso-titulo"><span className="paso-numero" aria-hidden="true">2</span><h2>Marca la opción</h2></div>
            {tarjeton
              ? <Tarjeton tarjeton={tarjeton} virtual={!presencial} seleccion={seleccion} onSeleccion={(v) => { setSeleccion(v); setConfirmando(false); }} deshabilitado={enviando} />
              : <p className="nota">{errorCarga || (abierta ? 'Cargando tarjetón…' : 'El tarjetón se muestra cuando la elección está en curso.')}</p>}
          </div>
          <div className="acciones">
            {error && <Aviso tipo="error">{error}</Aviso>}
            {!confirmando
              ? <button type="submit" className="boton boton-grande" disabled={!puedeRevisar}>Revisar voto</button>
              : <ConfirmacionVoto seleccion={nombreSeleccion} destino={mesaNombre} enviando={enviando} onDepositar={depositar} onVolver={() => setConfirmando(false)} />}
            {presencial && <Link to={`/elecciones/${id}/mi-mesa`}>Volver a mi mesa</Link>}
          </div>
        </form>
      </div>
    </section>
  );
}
