-- Índices detectados con mediciones/escala.js:
--  - participacion se consulta por votante (padrón con participación, trigger de votantes, emisión de códigos);
--  - la revisión busca mesas sin jurado por asignaciones.mesa_id.
CREATE INDEX idx_participacion_votante ON participacion(votante_id);
CREATE INDEX idx_asignaciones_mesa ON asignaciones(mesa_id, rol);
CREATE INDEX idx_comprobantes_mesa ON comprobantes(eleccion_id, mesa_id);
-- Cada cierre de mesa comprueba si quedan mesas abiertas en la elección
CREATE INDEX idx_mesas_estado ON mesas(eleccion_id, estado);
