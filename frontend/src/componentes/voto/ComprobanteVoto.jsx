import { useEffect, useRef } from 'react';

export const BORRADO_PRESENCIAL_MS = 60000;

/**
 * Comprobante del voto. Recibe SOLO el código anónimo y el canal: la opción
 * elegida y el texto `comprobante.contenido` que envía el servidor nunca llegan
 * aquí (los descarta la página al recibir la respuesta). No se afirma
 * anonimato absoluto: el código corresponde a una entrada de la auditoría
 * (con la mesa y la hora), no al documento ni a la opción.
 */
export default function ComprobanteVoto({ codigo, canal, onTerminar }) {
  const titulo = useRef(null);
  useEffect(() => { titulo.current?.focus(); }, []);
  const presencial = canal === 'presencial';
  return (
    <section className="comprobante" aria-labelledby="titulo-comprobante">
      <div className="sello" aria-hidden="true"><span>Voto registrado</span></div>
      <h1 id="titulo-comprobante" ref={titulo} tabIndex={-1}>Tu voto quedó registrado</h1>
      <dl className="datos">
        <dt>Código anónimo</dt><dd>{codigo}</dd>
        <dt>Canal</dt><dd>{presencial ? 'Presencial' : 'Virtual'}</dd>
      </dl>
      <p className="nota">El código no incluye tu documento ni la opción que elegiste. Este comprobante no muestra tu voto.</p>
      {presencial ? (
        <>
          <p className="nota">Esta pantalla se borrará automáticamente en un minuto para el siguiente votante.</p>
          <button type="button" className="boton" onClick={onTerminar}>Siguiente votante</button>
        </>
      ) : (
        <>
          <p className="nota">Has terminado tu participación. Puedes cerrar esta ventana.</p>
          <button type="button" className="boton boton-secundario" onClick={onTerminar}>Registrar otro voto</button>
        </>
      )}
    </section>
  );
}
