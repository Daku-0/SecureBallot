import { useState } from 'react';
import { useApi } from '../../estado/sesion.jsx';
import { describirError } from '../../api/errores.js';
import Aviso from '../../componentes/Aviso.jsx';
import EncabezadoPagina from '../../componentes/marco/EncabezadoPagina.jsx';

/** Verificación de un comprobante anónimo: confirma que el voto se depositó, sin revelar la opción. */
export default function Comprobante() {
  const api = useApi();
  const [codigo, setCodigo] = useState('');
  const [resultado, setResultado] = useState(null);
  const [error, setError] = useState('');
  async function verificar(e) {
    e.preventDefault(); setError(''); setResultado(null);
    const r = await api.verificarComprobante(codigo.trim());
    if (r.ok) setResultado(r.datos); else setError(describirError(r).mensaje);
  }
  return (
    <section className="pagina" aria-labelledby="titulo-comprobante-verificar">
      <EncabezadoPagina id="titulo-comprobante-verificar" titulo="Verificar comprobante" descripcion="Comprueba que tu voto quedó depositado. El comprobante no contiene tu identidad ni la opción que elegiste." />
      <div className="cuerpo">
        <section className="panel">
          <form className="campos" onSubmit={verificar}>
            <label className="campo"><span>Código del comprobante</span><input value={codigo} required maxLength={40} className="mono" placeholder="XXXX-XXXX-XXXX-XXXX" onChange={(e) => setCodigo(e.target.value)} /></label>
            <button type="submit" className="boton" style={{ alignSelf: 'flex-start' }}>Verificar</button>
          </form>
          {error && <Aviso tipo="error">{error}</Aviso>}
          {resultado && (resultado.existe
            ? <Aviso tipo="exito">Comprobante válido: el voto se depositó en «{resultado.mesa}» de la elección «{resultado.eleccion}».</Aviso>
            : <Aviso tipo="error">No existe ningún voto con ese comprobante.</Aviso>)}
        </section>
      </div>
    </section>
  );
}
