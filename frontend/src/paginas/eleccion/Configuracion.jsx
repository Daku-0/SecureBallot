import { useEffect, useState } from 'react';
import { useApi } from '../../estado/sesion.jsx';
import { useEleccion } from '../../estado/eleccion.jsx';
import { useOperacion } from '../../estado/useOperacion.js';
import { TIPOS_ELECCION, MODALIDADES, aLocal, deLocal } from '../../contexto.js';
import Aviso from '../../componentes/Aviso.jsx';
import ResultadoOperacion from '../../componentes/ResultadoOperacion.jsx';

const desde = (e) => ({
  nombre: e.nombre, descripcion: e.descripcion, tipo: e.tipo, modalidad: e.modalidad,
  fechaInscripcion: aLocal(e.fechaInscripcion), fechaPreparacion: aLocal(e.fechaPreparacion),
  fechaApertura: aLocal(e.fechaApertura), fechaCierre: aLocal(e.fechaCierre),
  reglas: { ...e.reglas },
});

/** Datos generales, fechas, modalidad y reglas. Solo editable antes de iniciar. */
export default function Configuracion() {
  const api = useApi();
  const { eleccion, puede } = useEleccion();
  const [d, setD] = useState(() => desde(eleccion));
  const { ejecutar, ocupada, fallo, exito } = useOperacion();
  const editable = puede('editarConfiguracion');
  useEffect(() => { setD(desde(eleccion)); }, [eleccion]);

  const r = (clave, valor) => setD({ ...d, reglas: { ...d.reglas, [clave]: valor } });
  function guardar(ev) {
    ev.preventDefault();
    ejecutar('guardar', () => api.actualizarEleccion(eleccion.id, {
      nombre: d.nombre, descripcion: d.descripcion, tipo: d.tipo, modalidad: d.modalidad,
      fechaInscripcion: deLocal(d.fechaInscripcion), fechaPreparacion: deLocal(d.fechaPreparacion),
      fechaApertura: deLocal(d.fechaApertura), fechaCierre: deLocal(d.fechaCierre),
      reglas: {
        votoEnBlanco: d.reglas.votoEnBlanco, mesaAsignadaObligatoria: d.reglas.mesaAsignadaObligatoria,
        otpMinutos: Number(d.reglas.otpMinutos), otpMaxIntentos: Number(d.reglas.otpMaxIntentos), otpMaxEmisiones: Number(d.reglas.otpMaxEmisiones),
        condiciones: d.reglas.condiciones,
      },
    }), { mensajeExito: 'Configuración guardada' });
  }

  return (
    <div className="cuerpo">
      {!editable && <Aviso>{['BORRADOR', 'CONFIGURADA'].includes(eleccion.estado) ? 'Solo el administrador electoral puede modificar la configuración.' : 'La elección ya se inició: la configuración está bloqueada y se muestra en solo lectura.'}</Aviso>}
      {editable && eleccion.estado === 'CONFIGURADA' && <Aviso>Si guardas cambios, la elección vuelve a borrador y habrá que revisarla de nuevo.</Aviso>}
      <form onSubmit={guardar} className="pagina" aria-busy={ocupada}>
        <fieldset className="panel" disabled={!editable}>
          <legend className="sr-only">Datos generales</legend>
          <h2>Datos generales</h2>
          <div className="fila fila-formulario">
            <label className="campo"><span>Nombre</span><input value={d.nombre} required minLength={3} maxLength={120} onChange={(e) => setD({ ...d, nombre: e.target.value })} /></label>
            <label className="campo"><span>Tipo</span>
              <select value={d.tipo} onChange={(e) => setD({ ...d, tipo: e.target.value })}>{TIPOS_ELECCION.map((t) => <option key={t.valor} value={t.valor}>{t.etiqueta}</option>)}</select></label>
            <label className="campo"><span>Modalidad</span>
              <select value={d.modalidad} onChange={(e) => setD({ ...d, modalidad: e.target.value })}>{MODALIDADES.map((t) => <option key={t.valor} value={t.valor}>{t.etiqueta}</option>)}</select>
              <small>Con canal virtual se crea la urna virtual; una elección solo virtual no admite mesas presenciales.</small></label>
          </div>
          <label className="campo"><span>Descripción</span><textarea rows={3} maxLength={2000} value={d.descripcion} onChange={(e) => setD({ ...d, descripcion: e.target.value })} /></label>
        </fieldset>

        <fieldset className="panel" disabled={!editable}>
          <legend className="sr-only">Fechas</legend>
          <h2>Fechas</h2>
          <p className="nota">Deben ir en orden. La votación solo se recibe entre la apertura y el cierre; la elección no puede iniciarse antes de la apertura.</p>
          <div className="fila fila-formulario">
            <label className="campo"><span>Inicio de inscripción</span><input type="datetime-local" value={d.fechaInscripcion} onChange={(e) => setD({ ...d, fechaInscripcion: e.target.value })} /></label>
            <label className="campo"><span>Inicio de preparación</span><input type="datetime-local" value={d.fechaPreparacion} onChange={(e) => setD({ ...d, fechaPreparacion: e.target.value })} /></label>
            <label className="campo"><span>Apertura</span><input type="datetime-local" value={d.fechaApertura} onChange={(e) => setD({ ...d, fechaApertura: e.target.value })} /></label>
            <label className="campo"><span>Cierre</span><input type="datetime-local" value={d.fechaCierre} onChange={(e) => setD({ ...d, fechaCierre: e.target.value })} /></label>
          </div>
        </fieldset>

        <fieldset className="panel" disabled={!editable}>
          <legend className="sr-only">Reglas</legend>
          <h2>Reglas del proceso</h2>
          <label className="radio"><input type="checkbox" checked={d.reglas.votoEnBlanco} onChange={(e) => r('votoEnBlanco', e.target.checked)} /> El tarjetón incluye la opción «voto en blanco»</label>
          <label className="radio"><input type="checkbox" checked={d.reglas.mesaAsignadaObligatoria} onChange={(e) => r('mesaAsignadaObligatoria', e.target.checked)} /> En el canal presencial, cada votante solo vota en la mesa que tiene asignada en el padrón</label>
          <div className="fila fila-formulario">
            <label className="campo"><span>Vigencia del código virtual (minutos)</span><input type="number" min={1} max={30} value={d.reglas.otpMinutos} onChange={(e) => r('otpMinutos', e.target.value)} /></label>
            <label className="campo"><span>Intentos fallidos por código</span><input type="number" min={1} max={10} value={d.reglas.otpMaxIntentos} onChange={(e) => r('otpMaxIntentos', e.target.value)} /></label>
            <label className="campo"><span>Códigos por votante cada 15 min</span><input type="number" min={1} max={10} value={d.reglas.otpMaxEmisiones} onChange={(e) => r('otpMaxEmisiones', e.target.value)} /></label>
          </div>
          <label className="campo"><span>Condiciones del proceso (texto informativo para votantes y operadores)</span>
            <textarea rows={3} maxLength={2000} value={d.reglas.condiciones} onChange={(e) => r('condiciones', e.target.value)} /></label>
        </fieldset>
        <ResultadoOperacion fallo={fallo} exito={exito} porDefecto="No se pudo guardar" />
        {editable && <div className="fila"><button type="submit" className="boton" disabled={ocupada}>{ocupada ? 'Guardando…' : 'Guardar configuración'}</button></div>}
      </form>
    </div>
  );
}
