/**
 * Encabezado de cada vista: título (h1, con el id que usa aria-labelledby),
 * descripción y, a la derecha, lo que la vista quiera mostrar (estado, acciones).
 */
export default function EncabezadoPagina({ id, titulo, descripcion, children }) {
  return (
    <header className="encabezado-pagina">
      <div>
        <h1 id={id}>{titulo}</h1>
        {descripcion && <p className="lead">{descripcion}</p>}
      </div>
      {children}
    </header>
  );
}
