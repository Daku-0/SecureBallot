import ConfirmarAccion from './ConfirmarAccion.jsx';

/** Cierre de una mesa con confirmación. Solo se ofrece si el servidor declara «cerrarMesa». */
export default function ConfirmarCierreMesa({ mesa, virtual = false, etiqueta, ocupada, enCurso, onConfirmar }) {
  const explicacion = `${virtual ? 'La urna virtual' : `La mesa ${mesa}`} dejará de recibir votos y no se podrá reabrir. `
    + 'Si es la última mesa abierta, la elección pasará automáticamente a cerrada.';
  return (
    <ConfirmarAccion operacion="cerrarMesa" etiqueta={etiqueta ?? (virtual ? 'Cerrar la urna virtual' : `Cerrar ${mesa}`)} explicacion={explicacion}
      confirmar="Sí, cerrar" enCursoTexto="Cerrando…" ocupada={ocupada} enCurso={enCurso} onConfirmar={onConfirmar} />
  );
}
