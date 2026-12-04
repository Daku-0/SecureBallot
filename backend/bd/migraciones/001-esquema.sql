-- ============================================================================
-- SecureBallot: esquema inicial.
-- Las reglas de integridad electoral se repiten aqui como TRIGGERS: aunque una
-- ruta olvidara una comprobacion, la base rechaza la modificacion.
-- Fechas en ISO-8601 (UTC).
-- ============================================================================

-- --- Cuentas de operadores (separadas de los votantes) ----------------------
CREATE TABLE operadores (
  id               INTEGER PRIMARY KEY,
  usuario          TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nombre           TEXT NOT NULL,
  sal              BLOB NOT NULL,
  hash             BLOB NOT NULL,
  admin_plataforma INTEGER NOT NULL DEFAULT 0 CHECK (admin_plataforma IN (0, 1)),
  activo           INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  debe_cambiar     INTEGER NOT NULL DEFAULT 0 CHECK (debe_cambiar IN (0, 1)),
  creado_en        TEXT NOT NULL
);

CREATE TABLE sesiones (
  id_hash     TEXT PRIMARY KEY,           -- SHA-256 del token: el token en claro solo lo tiene el navegador
  operador_id INTEGER NOT NULL REFERENCES operadores(id),
  csrf        TEXT NOT NULL,
  creada_en   INTEGER NOT NULL,
  expira_en   INTEGER NOT NULL,
  ultimo_uso  INTEGER NOT NULL
);
CREATE INDEX idx_sesiones_operador ON sesiones(operador_id);

CREATE TABLE intentos_acceso (usuario TEXT NOT NULL COLLATE NOCASE, en INTEGER NOT NULL);
CREATE INDEX idx_intentos_usuario ON intentos_acceso(usuario, en);

-- --- Elecciones y ciclo de vida ---------------------------------------------
CREATE TABLE estados_eleccion (estado TEXT PRIMARY KEY, editable INTEGER NOT NULL);
INSERT INTO estados_eleccion VALUES
  ('BORRADOR', 1), ('CONFIGURADA', 1), ('EN_CURSO', 0), ('CERRADA', 0),
  ('EN_ESCRUTINIO', 0), ('PUBLICADA', 0), ('ARCHIVADA', 0), ('CANCELADA', 0);

-- Grafo de transiciones permitidas (la aplicacion valida ademas permisos y condiciones)
CREATE TABLE transiciones (desde TEXT NOT NULL, hasta TEXT NOT NULL, PRIMARY KEY (desde, hasta));
INSERT INTO transiciones VALUES
  ('BORRADOR', 'CONFIGURADA'), ('CONFIGURADA', 'BORRADOR'), ('CONFIGURADA', 'EN_CURSO'),
  ('EN_CURSO', 'CERRADA'), ('CERRADA', 'EN_ESCRUTINIO'), ('EN_ESCRUTINIO', 'PUBLICADA'),
  ('PUBLICADA', 'ARCHIVADA'),
  ('BORRADOR', 'CANCELADA'), ('CONFIGURADA', 'CANCELADA'), ('EN_CURSO', 'CANCELADA'), ('CERRADA', 'CANCELADA'),
  ('CANCELADA', 'ARCHIVADA');

CREATE TABLE elecciones (
  id                 INTEGER PRIMARY KEY,
  nombre             TEXT NOT NULL,
  descripcion        TEXT NOT NULL DEFAULT '',
  tipo               TEXT NOT NULL,
  modalidad          TEXT NOT NULL CHECK (modalidad IN ('PRESENCIAL', 'VIRTUAL', 'MIXTA')),
  estado             TEXT NOT NULL DEFAULT 'BORRADOR' REFERENCES estados_eleccion(estado),
  fecha_inscripcion  TEXT,
  fecha_preparacion  TEXT,
  fecha_apertura     TEXT,
  fecha_cierre       TEXT,
  reglas             TEXT NOT NULL DEFAULT '{}',   -- JSON: ver backend/dominio/reglas.js
  escrutinio         TEXT,                          -- JSON del escrutinio consolidado (actas + totales)
  escrutinio_hash    TEXT,
  creada_por         INTEGER NOT NULL REFERENCES operadores(id),
  creada_en          TEXT NOT NULL,
  actualizada_en     TEXT NOT NULL,
  origen_id          INTEGER REFERENCES elecciones(id)   -- elección de la que se duplicó (Prototype)
);

CREATE TRIGGER elecciones_transicion BEFORE UPDATE OF estado ON elecciones
WHEN NEW.estado <> OLD.estado
  AND NOT EXISTS (SELECT 1 FROM transiciones WHERE desde = OLD.estado AND hasta = NEW.estado)
BEGIN SELECT RAISE(ABORT, 'TRANSICION_NO_PERMITIDA'); END;

CREATE TRIGGER elecciones_config_bloqueada BEFORE UPDATE OF nombre, descripcion, tipo, modalidad,
  fecha_inscripcion, fecha_preparacion, fecha_apertura, fecha_cierre, reglas ON elecciones
WHEN (SELECT editable FROM estados_eleccion WHERE estado = OLD.estado) = 0
BEGIN SELECT RAISE(ABORT, 'ELECCION_BLOQUEADA'); END;

CREATE TRIGGER elecciones_escrutinio_inmutable BEFORE UPDATE OF escrutinio, escrutinio_hash ON elecciones
WHEN OLD.escrutinio IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'ESCRUTINIO_INMUTABLE'); END;

CREATE TRIGGER elecciones_sin_borrado BEFORE DELETE ON elecciones
BEGIN SELECT RAISE(ABORT, 'ELECCION_NO_SE_BORRA'); END;

-- --- Estructura electoral configurable --------------------------------------
-- Unidades organizativas o territoriales de cualquier nivel (sede, edificio, municipio, puesto...)
CREATE TABLE nodos (
  id          INTEGER PRIMARY KEY,
  eleccion_id INTEGER NOT NULL REFERENCES elecciones(id),
  padre_id    INTEGER REFERENCES nodos(id),
  nombre      TEXT NOT NULL,
  nivel       TEXT NOT NULL,
  es_puesto   INTEGER NOT NULL DEFAULT 0 CHECK (es_puesto IN (0, 1))   -- lugar físico de votación
);
CREATE INDEX idx_nodos_eleccion ON nodos(eleccion_id, padre_id);
CREATE UNIQUE INDEX idx_nodos_nombre ON nodos(eleccion_id, IFNULL(padre_id, 0), nombre);

CREATE TABLE mesas (
  id          INTEGER PRIMARY KEY,
  eleccion_id INTEGER NOT NULL REFERENCES elecciones(id),
  nodo_id     INTEGER REFERENCES nodos(id),            -- NULL: directamente en la raíz (o urna virtual)
  nombre      TEXT NOT NULL,
  canal       TEXT NOT NULL CHECK (canal IN ('PRESENCIAL', 'VIRTUAL')),
  estado      TEXT NOT NULL DEFAULT 'ABIERTA' CHECK (estado IN ('ABIERTA', 'CERRADA')),
  cerrada_en  TEXT,
  cerrada_por INTEGER REFERENCES operadores(id)
);
CREATE INDEX idx_mesas_eleccion ON mesas(eleccion_id, nodo_id);
CREATE UNIQUE INDEX idx_mesas_nombre ON mesas(eleccion_id, IFNULL(nodo_id, 0), nombre);
CREATE UNIQUE INDEX idx_mesas_virtual ON mesas(eleccion_id) WHERE canal = 'VIRTUAL';

-- Estructura: solo se modifica mientras la elección es editable
CREATE TRIGGER nodos_ins BEFORE INSERT ON nodos
WHEN (SELECT e.editable FROM elecciones x JOIN estados_eleccion e ON e.estado = x.estado WHERE x.id = NEW.eleccion_id) = 0
BEGIN SELECT RAISE(ABORT, 'ELECCION_BLOQUEADA'); END;
CREATE TRIGGER nodos_upd BEFORE UPDATE ON nodos
WHEN (SELECT e.editable FROM elecciones x JOIN estados_eleccion e ON e.estado = x.estado WHERE x.id = OLD.eleccion_id) = 0
BEGIN SELECT RAISE(ABORT, 'ELECCION_BLOQUEADA'); END;
CREATE TRIGGER nodos_del BEFORE DELETE ON nodos
WHEN (SELECT e.editable FROM elecciones x JOIN estados_eleccion e ON e.estado = x.estado WHERE x.id = OLD.eleccion_id) = 0
BEGIN SELECT RAISE(ABORT, 'ELECCION_BLOQUEADA'); END;

CREATE TRIGGER mesas_ins BEFORE INSERT ON mesas
WHEN (SELECT e.editable FROM elecciones x JOIN estados_eleccion e ON e.estado = x.estado WHERE x.id = NEW.eleccion_id) = 0
BEGIN SELECT RAISE(ABORT, 'ELECCION_BLOQUEADA'); END;
CREATE TRIGGER mesas_del BEFORE DELETE ON mesas
WHEN (SELECT e.editable FROM elecciones x JOIN estados_eleccion e ON e.estado = x.estado WHERE x.id = OLD.eleccion_id) = 0
BEGIN SELECT RAISE(ABORT, 'ELECCION_BLOQUEADA'); END;
CREATE TRIGGER mesas_upd_estructura BEFORE UPDATE OF nombre, nodo_id, canal, eleccion_id ON mesas
WHEN (SELECT e.editable FROM elecciones x JOIN estados_eleccion e ON e.estado = x.estado WHERE x.id = OLD.eleccion_id) = 0
BEGIN SELECT RAISE(ABORT, 'ELECCION_BLOQUEADA'); END;
-- Una mesa cerrada no se reabre, y solo se cierra con la elección en curso
CREATE TRIGGER mesas_no_reabrir BEFORE UPDATE OF estado ON mesas
WHEN OLD.estado = 'CERRADA' AND NEW.estado <> 'CERRADA'
BEGIN SELECT RAISE(ABORT, 'MESA_NO_SE_REABRE'); END;
CREATE TRIGGER mesas_cierre_en_curso BEFORE UPDATE OF estado ON mesas
WHEN NEW.estado = 'CERRADA' AND OLD.estado = 'ABIERTA'
  AND (SELECT estado FROM elecciones WHERE id = OLD.eleccion_id) <> 'EN_CURSO'
BEGIN SELECT RAISE(ABORT, 'ELECCION_NO_EN_CURSO'); END;

-- --- Candidatos / opciones del tarjetón ---------------------------------------
CREATE TABLE opciones (
  id          INTEGER PRIMARY KEY,
  eleccion_id INTEGER NOT NULL REFERENCES elecciones(id),
  posicion    INTEGER NOT NULL,
  nombre      TEXT NOT NULL,
  lista       TEXT NOT NULL DEFAULT '',     -- partido, lista, plancha o movimiento
  descripcion TEXT NOT NULL DEFAULT '',     -- texto del tarjetón (propuesta)
  estado      TEXT NOT NULL DEFAULT 'ACTIVA' CHECK (estado IN ('ACTIVA', 'RETIRADA'))
);
CREATE INDEX idx_opciones_eleccion ON opciones(eleccion_id);
CREATE UNIQUE INDEX idx_opciones_nombre ON opciones(eleccion_id, nombre);

CREATE TRIGGER opciones_ins BEFORE INSERT ON opciones
WHEN (SELECT e.editable FROM elecciones x JOIN estados_eleccion e ON e.estado = x.estado WHERE x.id = NEW.eleccion_id) = 0
BEGIN SELECT RAISE(ABORT, 'ELECCION_BLOQUEADA'); END;
CREATE TRIGGER opciones_upd BEFORE UPDATE ON opciones
WHEN (SELECT e.editable FROM elecciones x JOIN estados_eleccion e ON e.estado = x.estado WHERE x.id = OLD.eleccion_id) = 0
BEGIN SELECT RAISE(ABORT, 'ELECCION_BLOQUEADA'); END;
CREATE TRIGGER opciones_del BEFORE DELETE ON opciones
BEGIN SELECT RAISE(ABORT, 'OPCION_NO_SE_BORRA'); END;   -- se retira (estado RETIRADA), no se borra

-- --- Padrón electoral ---------------------------------------------------------
CREATE TABLE votantes (
  id             INTEGER PRIMARY KEY,
  eleccion_id    INTEGER NOT NULL REFERENCES elecciones(id),
  documento      TEXT NOT NULL,
  nombre         TEXT NOT NULL,
  telefono       TEXT,                         -- formato internacional; necesario para el canal virtual
  mesa_id        INTEGER REFERENCES mesas(id) ON DELETE SET NULL,
  habilitado     INTEGER NOT NULL DEFAULT 1 CHECK (habilitado IN (0, 1)),
  creado_en      TEXT NOT NULL,
  actualizado_en TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_votantes_documento ON votantes(eleccion_id, documento);
CREATE INDEX idx_votantes_mesa ON votantes(mesa_id);
CREATE INDEX idx_votantes_nombre ON votantes(eleccion_id, nombre);

CREATE TRIGGER votantes_ins BEFORE INSERT ON votantes
WHEN (SELECT e.editable FROM elecciones x JOIN estados_eleccion e ON e.estado = x.estado WHERE x.id = NEW.eleccion_id) = 0
BEGIN SELECT RAISE(ABORT, 'ELECCION_BLOQUEADA'); END;
CREATE TRIGGER votantes_del BEFORE DELETE ON votantes
WHEN (SELECT e.editable FROM elecciones x JOIN estados_eleccion e ON e.estado = x.estado WHERE x.id = OLD.eleccion_id) = 0
BEGIN SELECT RAISE(ABORT, 'ELECCION_BLOQUEADA'); END;
-- Con la elección iniciada solo se admite la excepción definida: inhabilitar (1 -> 0) a quien aún no votó
CREATE TRIGGER votantes_upd BEFORE UPDATE ON votantes
WHEN (SELECT e.editable FROM elecciones x JOIN estados_eleccion e ON e.estado = x.estado WHERE x.id = OLD.eleccion_id) = 0
  AND (NEW.documento IS NOT OLD.documento OR NEW.nombre IS NOT OLD.nombre OR NEW.telefono IS NOT OLD.telefono
       OR NEW.mesa_id IS NOT OLD.mesa_id OR NEW.eleccion_id IS NOT OLD.eleccion_id OR NEW.habilitado > OLD.habilitado
       OR (SELECT estado FROM elecciones WHERE id = OLD.eleccion_id) <> 'EN_CURSO'
       OR EXISTS (SELECT 1 FROM participacion p WHERE p.votante_id = OLD.id))
BEGIN SELECT RAISE(ABORT, 'ELECCION_BLOQUEADA'); END;

-- --- Personal electoral por elección ------------------------------------------
-- Antes de iniciar se pueden asignar y quitar libremente (queda en la auditoría).
-- Desde que se inicia es historial: una asignación se RETIRA (hasta), nunca se borra ni se reescribe.
CREATE TABLE asignaciones (
  id           INTEGER PRIMARY KEY,
  eleccion_id  INTEGER NOT NULL REFERENCES elecciones(id),
  operador_id  INTEGER NOT NULL REFERENCES operadores(id),
  rol          TEXT NOT NULL CHECK (rol IN ('ADMIN_ELECTORAL', 'AUDITOR', 'JURADO')),
  mesa_id      INTEGER REFERENCES mesas(id),
  desde        TEXT NOT NULL,
  hasta        TEXT,
  asignada_por INTEGER NOT NULL REFERENCES operadores(id),
  retirada_por INTEGER REFERENCES operadores(id),
  motivo       TEXT,
  CHECK ((rol = 'JURADO') = (mesa_id IS NOT NULL))
);
CREATE INDEX idx_asignaciones_eleccion ON asignaciones(eleccion_id, rol);
CREATE INDEX idx_asignaciones_operador ON asignaciones(operador_id, eleccion_id);
CREATE UNIQUE INDEX idx_asignaciones_vigente ON asignaciones(eleccion_id, operador_id, rol, IFNULL(mesa_id, 0)) WHERE hasta IS NULL;

CREATE TRIGGER asignaciones_sin_borrado BEFORE DELETE ON asignaciones
WHEN (SELECT e.editable FROM elecciones x JOIN estados_eleccion e ON e.estado = x.estado WHERE x.id = OLD.eleccion_id) = 0
BEGIN SELECT RAISE(ABORT, 'ASIGNACION_NO_SE_BORRA'); END;
CREATE TRIGGER asignaciones_solo_retiro BEFORE UPDATE ON asignaciones
WHEN OLD.hasta IS NOT NULL OR NEW.hasta IS NULL
  OR NEW.operador_id IS NOT OLD.operador_id OR NEW.rol IS NOT OLD.rol OR NEW.mesa_id IS NOT OLD.mesa_id
  OR NEW.desde IS NOT OLD.desde OR NEW.eleccion_id IS NOT OLD.eleccion_id OR NEW.asignada_por IS NOT OLD.asignada_por
BEGIN SELECT RAISE(ABORT, 'ASIGNACION_INMUTABLE'); END;

-- --- Votación -----------------------------------------------------------------
-- Participación: QUIÉN votó, en qué canal/mesa y cuándo. NO guarda la opción.
CREATE TABLE participacion (
  eleccion_id   INTEGER NOT NULL REFERENCES elecciones(id),
  votante_id    INTEGER NOT NULL REFERENCES votantes(id),
  canal         TEXT NOT NULL CHECK (canal IN ('PRESENCIAL', 'VIRTUAL')),
  mesa_id       INTEGER NOT NULL REFERENCES mesas(id),
  registrada_en TEXT NOT NULL,
  habilitada_por INTEGER REFERENCES operadores(id),
  PRIMARY KEY (eleccion_id, votante_id)
);
CREATE INDEX idx_participacion_mesa ON participacion(mesa_id);
CREATE TRIGGER participacion_ins BEFORE INSERT ON participacion
WHEN (SELECT estado FROM elecciones WHERE id = NEW.eleccion_id) <> 'EN_CURSO'
  OR (SELECT estado FROM mesas WHERE id = NEW.mesa_id) <> 'ABIERTA'
BEGIN SELECT RAISE(ABORT, 'VOTACION_NO_DISPONIBLE'); END;
CREATE TRIGGER participacion_inmutable BEFORE UPDATE ON participacion BEGIN SELECT RAISE(ABORT, 'PARTICIPACION_INMUTABLE'); END;
CREATE TRIGGER participacion_sin_borrado BEFORE DELETE ON participacion BEGIN SELECT RAISE(ABORT, 'PARTICIPACION_INMUTABLE'); END;

-- Conteo por mesa y opción: QUÉ se votó, sin identidad ni hora. Solo admite sumar de a 1.
-- clave: id de la opción, o 'VOTO_BLANCO'.
CREATE TABLE conteos (
  eleccion_id INTEGER NOT NULL REFERENCES elecciones(id),
  mesa_id     INTEGER NOT NULL REFERENCES mesas(id),
  clave       TEXT NOT NULL,
  votos       INTEGER NOT NULL CHECK (votos >= 0),
  PRIMARY KEY (mesa_id, clave)
) WITHOUT ROWID;
CREATE TRIGGER conteos_ins BEFORE INSERT ON conteos
WHEN NEW.votos <> 1
  OR (SELECT estado FROM elecciones WHERE id = NEW.eleccion_id) <> 'EN_CURSO'
  OR (SELECT estado FROM mesas WHERE id = NEW.mesa_id) <> 'ABIERTA'
BEGIN SELECT RAISE(ABORT, 'CONTEO_PROTEGIDO'); END;
CREATE TRIGGER conteos_upd BEFORE UPDATE ON conteos
WHEN NEW.votos <> OLD.votos + 1 OR NEW.clave IS NOT OLD.clave OR NEW.mesa_id IS NOT OLD.mesa_id
  OR (SELECT estado FROM elecciones WHERE id = OLD.eleccion_id) <> 'EN_CURSO'
  OR (SELECT estado FROM mesas WHERE id = OLD.mesa_id) <> 'ABIERTA'
BEGIN SELECT RAISE(ABORT, 'CONTEO_PROTEGIDO'); END;
CREATE TRIGGER conteos_sin_borrado BEFORE DELETE ON conteos BEGIN SELECT RAISE(ABORT, 'CONTEO_PROTEGIDO'); END;

-- Comprobantes anónimos: permiten al votante verificar que su voto se depositó.
-- Sin votante, sin opción y sin hora; WITHOUT ROWID + clave aleatoria: el orden físico no revela el orden de llegada.
CREATE TABLE comprobantes (
  codigo      TEXT PRIMARY KEY,
  eleccion_id INTEGER NOT NULL REFERENCES elecciones(id),
  mesa_id     INTEGER NOT NULL REFERENCES mesas(id)
) WITHOUT ROWID;
CREATE TRIGGER comprobantes_inmutable BEFORE UPDATE ON comprobantes BEGIN SELECT RAISE(ABORT, 'COMPROBANTE_INMUTABLE'); END;
CREATE TRIGGER comprobantes_sin_borrado BEFORE DELETE ON comprobantes BEGIN SELECT RAISE(ABORT, 'COMPROBANTE_INMUTABLE'); END;

-- Códigos de verificación (OTP) del canal virtual: solo el hash, con vencimiento e intentos
CREATE TABLE codigos_otp (
  eleccion_id INTEGER NOT NULL REFERENCES elecciones(id),
  votante_id  INTEGER NOT NULL REFERENCES votantes(id),
  sal         BLOB NOT NULL,
  hash        BLOB NOT NULL,
  expira_en   INTEGER NOT NULL,
  intentos    INTEGER NOT NULL DEFAULT 0,
  emitido_en  INTEGER NOT NULL,
  PRIMARY KEY (eleccion_id, votante_id)
);
CREATE TABLE emisiones_otp (eleccion_id INTEGER NOT NULL, votante_id INTEGER NOT NULL, en INTEGER NOT NULL);
CREATE INDEX idx_emisiones_otp ON emisiones_otp(eleccion_id, votante_id, en);

-- Transporte SIMULADO de SMS (única parte emulada: no hay proveedor de mensajería)
CREATE TABLE sms_simulados (
  id        INTEGER PRIMARY KEY,
  telefono  TEXT NOT NULL,
  texto     TEXT NOT NULL,
  enviado_en INTEGER NOT NULL
);
CREATE INDEX idx_sms_telefono ON sms_simulados(telefono, enviado_en);

-- --- Auditoría encadenada (solo se añade) ---------------------------------------
-- Una cadena de huellas por elección (eleccion_id NULL: cadena de la plataforma).
CREATE TABLE auditoria (
  id             INTEGER PRIMARY KEY,
  eleccion_id    INTEGER REFERENCES elecciones(id),
  registrada_en  TEXT NOT NULL,
  nivel          TEXT NOT NULL,
  evento         TEXT NOT NULL,
  actor          TEXT,
  contexto       TEXT NOT NULL,
  hash_anterior  TEXT NOT NULL,
  hash           TEXT NOT NULL
);
CREATE INDEX idx_auditoria_eleccion ON auditoria(eleccion_id, id);
CREATE TRIGGER auditoria_inmutable BEFORE UPDATE ON auditoria BEGIN SELECT RAISE(ABORT, 'AUDITORIA_INMUTABLE'); END;
CREATE TRIGGER auditoria_sin_borrado BEFORE DELETE ON auditoria BEGIN SELECT RAISE(ABORT, 'AUDITORIA_INMUTABLE'); END;
