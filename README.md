# SecureBallot

Plataforma académica de **gestión de procesos electorales**: permite crear y administrar varias elecciones independientes, configurar su estructura, candidatos, padrón y personal, ejecutarlas por canal presencial, virtual o mixto, cerrar las mesas, realizar el escrutinio, publicar los resultados y consultar una auditoría encadenada que no se puede modificar.

Está pensada para organizar, por ejemplo, una elección estudiantil universitaria, con una estructura que también se adapta a procesos municipales o departamentales. Todo funciona con persistencia real (SQLite), validaciones, permisos y operaciones verificables. **La única parte simulada es el transporte del SMS** con el código de verificación del canal virtual, porque el proyecto no cuenta con un proveedor de mensajería.

> **Advertencia.** SecureBallot es funcional dentro de su alcance académico, pero **no es un sistema certificado ni apto para elecciones oficiales reales**. No ha pasado auditorías de seguridad externas, no tiene alta disponibilidad y sus mediciones de rendimiento corresponden a un solo equipo (ver [Limitaciones](#limitaciones)).

---

## Contenido

1. [Funcionalidades](#funcionalidades)
2. [Requisitos](#requisitos)
3. [Instalación y ejecución](#instalación-y-ejecución)
4. [Acceso inicial del administrador](#acceso-inicial-del-administrador)
5. [Recorrido completo de una elección](#recorrido-completo-de-una-elección)
6. [Ciclo de vida e integridad electoral](#ciclo-de-vida-e-integridad-electoral)
7. [Seguridad y secreto del voto](#seguridad-y-secreto-del-voto)
8. [Patrones de diseño](#patrones-de-diseño)
9. [Arquitectura y estructura del proyecto](#arquitectura-y-estructura-del-proyecto)
10. [Pruebas](#pruebas)
11. [Mediciones de rendimiento](#mediciones-de-rendimiento)
12. [Limitaciones](#limitaciones)

---

## Funcionalidades

| Área | Qué permite |
|---|---|
| **Elecciones** | Crear varias elecciones independientes (nombre, descripción, tipo: estudiantil, institucional, municipal, departamental, nacional u otra). Cada una tiene su propia configuración, padrón, personal, resultados y auditoría. Una elección puede **duplicarse como borrador** (copia estructura, candidatos y reglas; no copia padrón, personal, votos ni fechas). |
| **Modalidad** | Presencial, virtual o mixta. Con canal virtual se crea automáticamente la urna virtual; una elección solo virtual no admite mesas presenciales. |
| **Fechas y reglas** | Fechas de inscripción, preparación, apertura y cierre (deben ir en orden). Reglas configurables: voto en blanco, obligación de votar en la mesa asignada, vigencia del código virtual, intentos fallidos y códigos permitidos por votante, y un texto de condiciones del proceso. |
| **Estructura electoral** | Niveles libres por elección (universidad → sede → edificio → mesa, departamento → municipio → puesto → mesa, o solo una lista de mesas). Las unidades pueden marcarse como puesto físico. Creación de mesas por lotes (hasta 500 por lote) e importación de la estructura desde CSV o Excel con vista previa. |
| **Candidatos** | Registro, edición, retiro, reactivación y orden en el tarjetón de candidatos, listas u opciones. Retirar no borra: la opción queda fuera del tarjetón. |
| **Padrón** | Registro individual, edición, habilitar/deshabilitar y retiro de votantes; asignación opcional a una mesa. Importación desde **CSV o Excel (.xlsx)** en dos pasos: el servidor valida todo (documento, nombre, teléfono, mesa, duplicados en el archivo y en el padrón) y muestra el detalle por fila antes de guardar. Búsqueda, filtros y paginación. Consulta de participación (votó / no votó, canal, mesa y hora) **sin el sentido del voto**. |
| **Cuentas y personal** | El administrador de la plataforma crea las cuentas de operadores (separadas de los votantes), las activa o desactiva y asigna contraseñas temporales. En cada elección se asignan administradores electorales, auditores y jurados por mesa; las asignaciones son independientes en cada elección y quedan en un historial. |
| **Votación** | Presencial: el jurado, con su sesión, habilita el voto solo en las mesas que tiene asignadas. Virtual: el votante pide un código de 6 dígitos que llega a su teléfono (transporte simulado) y vota desde su equipo. Un voto por persona en todos los canales. |
| **Comprobantes** | Cada voto genera un comprobante anónimo verificable en la sección pública «Verificar comprobante» (confirma la elección y la mesa, nunca la opción). |
| **Cierre y escrutinio** | Los jurados cierran sus mesas (el administrador puede cerrar cualquiera, incluida la urna virtual). Con la última mesa la elección pasa a cerrada. El escrutinio levanta un **acta por mesa** que compara votos, participación y comprobantes, consolida los resultados por unidad y guarda una **foto inmutable con huella SHA-256**. |
| **Publicación** | El administrador publica si todas las actas cuadran; los resultados quedan visibles en la sección pública. Aviso opcional por SMS simulado. Reportes de texto con encabezado, firmante, marca de agua y observaciones. |
| **Auditoría** | Bitácora por elección (y una de la plataforma) con quién, cuándo y qué; cada entrada guarda la huella de la anterior y la base rechaza modificarla o borrarla. Verificación de la cadena desde la interfaz. |
| **Persistencia** | SQLite en archivo: elecciones, configuraciones, cuentas, sesiones, asignaciones, padrón, candidatos, estructura, participación, conteos, comprobantes, escrutinio y auditoría se conservan al reiniciar el servidor. |

Sobre la **custodia**: la integridad de lo emitido se protege con tablas de solo inserción, la foto inmutable del escrutinio con su huella y la cadena de auditoría. No hay una urna cifrada ni custodia de claves por terceros.

---

## Requisitos

- **Node.js 22.22.2 o superior** con npm (la raíz exige `>=22.13.0` por `node:sqlite`; el frontend declara `>=22.22.2`). Se desarrolló y probó con Node 24.15.
- No se necesita instalar ni configurar un motor de base de datos: se usa el módulo `node:sqlite` incluido en Node. Según la versión de Node puede aparecer un aviso `ExperimentalWarning` de SQLite; no afecta el funcionamiento.
- Un navegador moderno.

---

## Instalación y ejecución

Desde la carpeta raíz del proyecto (`SecureBallot/`):

```bash
# 1. Dependencias de la raíz (Jest para las pruebas)
npm install

# 2. Dependencias del frontend
npm --prefix frontend install

# 3. Compilar la interfaz (genera frontend/dist, que sirve el backend)
npm run build:frontend

# 4. Arrancar el servidor (API + interfaz)
npm start
```

Abrir <http://localhost:3001>.

### Variables de entorno

| Variable | Efecto | Por defecto |
|---|---|---|
| `PORT` | Puerto del servidor | `3001` |
| `SB_BD` | Ruta del archivo de la base de datos | `datos/secureballot.db` (la carpeta `datos/` está en `.gitignore`) |
| `SB_ADMIN_CLAVE` | Contraseña inicial del administrador en la **primera** ejecución (si no se define, se genera una aleatoria) | — |
| `SB_SMS_SIMULADO` | `no` desactiva el buzón del teléfono simulado (`/api/sms-simulado`) | activo |

Ejemplo en PowerShell: `$env:PORT=4000; npm start`. En bash: `PORT=4000 npm start`.

### Modo desarrollo de la interfaz

`frontend/vite.config.js` reenvía `/api` a `http://localhost:3001`, de modo que con el servidor arrancado (`npm start`) se puede usar el servidor de desarrollo de Vite:

```bash
npm --prefix frontend run dev      # http://localhost:5173
```

### Datos y reinicio

El servidor crea la base y aplica las migraciones de `backend/bd/migraciones/` automáticamente. Al detenerlo y volver a arrancarlo con el mismo `SB_BD`, todo el estado se conserva, incluidas las sesiones abiertas (vencen a las 8 horas o tras 30 minutos de inactividad). Para empezar de cero basta con usar otro archivo en `SB_BD` (o borrar el archivo de datos con el servidor detenido).

---

## Acceso inicial del administrador

En la **primera ejecución** (base sin operadores) el servidor crea la cuenta `admin`, administradora de la plataforma:

- Si no se definió `SB_ADMIN_CLAVE`, genera una **contraseña temporal aleatoria** y la imprime **una sola vez** en la consola del servidor:

  ```
  Primera ejecución: se creó el administrador de la plataforma.
    usuario: admin   contraseña temporal: ••••••••••••••
    Deberá cambiarla al iniciar sesión. Este mensaje no se vuelve a mostrar.
  ```

- Si se definió `SB_ADMIN_CLAVE`, esa es la contraseña inicial (debe tener al menos 10 caracteres con letras y números) y no se imprime.

En ambos casos la cuenta queda marcada como **contraseña temporal**: al entrar con «Acceso de operadores», la interfaz solo permite cambiarla y el servidor rechaza cualquier otra operación (`CAMBIO_CONTRASENA_REQUERIDO`) hasta hacerlo. Lo mismo ocurre con las cuentas que crea el administrador y con las contraseñas que restablece.

Otras reglas de las sesiones: cookie `HttpOnly` y `SameSite=Strict`, token anti-CSRF en toda petición que modifica, cierre por inactividad y bloqueo tras 5 intentos fallidos en 10 minutos.

---

## Recorrido completo de una elección

Este recorrido se verificó de principio a fin en el navegador contra el servidor real.

**1. Cuentas** — Como `admin`, en **Operadores**, crear las cuentas de las personas que operarán (por ejemplo, una jurado y una auditora) con contraseñas temporales.

**2. Elección** — En **Elecciones → Nueva elección**: nombre, tipo y modalidad. Se crea en **borrador** y abre su sección de configuración.

**3. Configuración** — Pestaña **Configuración**: descripción, fechas (inscripción, preparación, apertura y cierre) y reglas.

**4. Estructura** — Pestaña **Estructura**: seleccionar una unidad (o la raíz), agregar subdivisiones con el nivel que corresponda y crear mesas. También se puede importar un archivo con las columnas `ruta` y `mesas`, por ejemplo:

```csv
ruta,mesas
Departamento:Santander > Municipio:Girón > Puesto:Escuela 1,12
Departamento:Santander > Municipio:Lebrija > Puesto:Colegio,Mesa A;Mesa B
```

**5. Candidatos** — Pestaña **Candidatos**: registrar candidatos, listas u opciones y ordenar el tarjetón.

**6. Padrón** — Pestaña **Padrón**: registrar votantes uno a uno o importar un CSV/Excel. La pestaña ofrece una plantilla:

```csv
documento,nombre,telefono,mesa
1000000001,Nombre Apellido,+573001234567,Sede Centro > Edificio A > Mesa 1
```

El teléfono (formato internacional) es necesario para el canal virtual; la mesa es opcional (nombre único o ruta completa). La vista previa indica qué filas son nuevas, cuáles ya existen y cuáles tienen errores; nada se guarda hasta confirmar.

**7. Personal** — Pestaña **Personal**: asignar jurados a cada mesa presencial, auditores y, si se desea, otros administradores electorales.

**8. Revisión e inicio** — Pestaña **Resumen**: la revisión de la configuración lista los errores que impiden avanzar (sin candidatos, mesas presenciales sin jurado, padrón vacío, fechas fuera de orden, etc.) y las advertencias. Sin errores, **Marcar como configurada** y, desde la fecha de apertura, **Iniciar la elección**. A partir de ahí la configuración queda bloqueada.

**9. Votación**
- *Presencial*: la jurado entra con su cuenta, abre **Mi mesa → Habilitar voto**, verifica en persona al votante, digita su documento y el votante marca el tarjetón.
- *Virtual*: el votante va a **Votar** (sin iniciar sesión), elige la elección, escribe su documento y pide el código. El SMS simulado se lee en **Teléfono simulado** escribiendo el número registrado en el padrón. Con el código marca su opción y deposita el voto.
- Ambos reciben un comprobante anónimo que pueden comprobar en **Verificar comprobante**.

**10. Jornada y cierre** — Administradores y auditores siguen la participación en **Jornada**. Los jurados cierran sus mesas en **Mi mesa** y el administrador cierra la urna virtual (o cualquier mesa). Al cerrar la última, la elección pasa a **cerrada**. El administrador también puede cerrarla desde el Resumen cuando ya pasó la hora de cierre (se cierran las mesas pendientes).

**11. Escrutinio** — El auditor o el administrador abre **Resultados → Realizar el escrutinio**: se ven el resultado provisional, las actas por mesa (si cuadran) y el consolidado por unidad. Se pueden generar reportes.

**12. Publicación** — El administrador publica desde **Resultados** (opcionalmente con aviso por SMS simulado). Los resultados quedan disponibles para cualquiera en **Resultados** de la parte pública.

**13. Auditoría y archivo** — La pestaña **Auditoría** muestra la bitácora y verifica la cadena de huellas. Finalmente, la elección puede **archivarse** con una justificación.

---

## Ciclo de vida e integridad electoral

```
BORRADOR ⇄ CONFIGURADA → EN_CURSO → CERRADA → EN_ESCRUTINIO → PUBLICADA → ARCHIVADA
   └───────────┴───────────┴──────────┴──→ CANCELADA → ARCHIVADA   (con justificación)
```

- **Borrador y configurada** son los únicos estados editables. Cualquier cambio en una elección configurada la devuelve a borrador (la revisión que la aprobó ya no describe lo que hay).
- **Iniciar** exige que la revisión no tenga errores y que haya llegado la fecha de apertura. Los votos solo se reciben con la elección en curso y entre la apertura y el cierre.
- **Desde que se inicia**, no se pueden modificar candidatos ni el tarjetón, reglas, fechas, modalidad ni estructura, ni incorporar o retirar votantes. Una mesa cerrada no se reabre.
- **Excepciones definidas explícitamente** (solo el administrador electoral, con justificación obligatoria y registro en la auditoría):
  - asignar o retirar personal con la elección iniciada: la asignación retirada queda en el historial con fecha, autor y motivo; no se borra ni se reescribe;
  - inhabilitar a un votante que **aún no ha votado**.
- **Cancelar** (desde borrador, configurada, en curso o cerrada) y **archivar** exigen justificación. No existe un botón para reiniciar una elección ni para borrar su historial; las elecciones no se eliminan.
- **El escrutinio** solo se realiza una vez; su foto queda inmutable. La **publicación** se bloquea si alguna acta no cuadra.

**Doble protección.** Estas reglas las aplica el servidor (patrón State en `backend/dominio/estados-eleccion.js` y `backend/dominio/ciclo-vida-eleccion.js`, permisos por rol en `backend/dominio/permisos.js`) y además la base de datos mediante *triggers* (`backend/bd/migraciones/001-esquema.sql`): grafo de transiciones permitidas, bloqueo de configuración, estructura, candidatos y padrón tras el inicio, conteos que solo suman de a uno, y participación, comprobantes, escrutinio y auditoría que no admiten modificación ni borrado. Aunque alguien saltara la API, la base rechazaría el cambio.

### Permisos por elección

| Rol (en cada elección) | Puede |
|---|---|
| Administrador de la plataforma | Crear elecciones y cuentas, duplicar elecciones; actúa como administrador electoral en todas |
| Administrador electoral | Configurar la elección, padrón, personal y estructura; iniciar, cerrar, publicar, cancelar y archivar; cerrar cualquier mesa |
| Auditor | Consultar padrón, participación, resultados y auditoría; realizar el escrutinio. No puede ser jurado ni administrador en la misma elección |
| Jurado de mesa | Habilitar votos y cerrar **solo** sus mesas asignadas |
| Votante (sin sesión) | Votar por el canal virtual, verificar su comprobante y ver resultados publicados |

La interfaz solo ofrece lo que el servidor declara en `accionesPermitidas`, y el servidor vuelve a autorizar cada operación.

---

## Seguridad y secreto del voto

- **Separación quién / qué.** La tabla de participación registra quién votó, en qué canal, mesa y hora, pero no la opción. Los conteos guardan solo totales por mesa y opción, sin identidad ni hora. Ningún registro relaciona a una persona con su voto.
- **Comprobante anónimo.** No contiene documento, opción ni hora, y se guarda en una tabla sin orden de inserción observable. El evento de auditoría «Voto registrado» indica la mesa y el canal, no el comprobante. No se afirma anonimato absoluto: la participación conserva la mesa y la hora de cada votante.
- **Código virtual.** Se genera en el servidor, se guarda solo su huella con sal, vence (de 1 a 30 minutos, 5 por defecto), se invalida tras los intentos fallidos configurados y es de un solo uso. La respuesta al pedirlo es la misma exista o no el documento.
- **Contraseñas** con `scrypt` y sal propia; el token de sesión solo se guarda como SHA-256.
- **Resultados** ocultos durante la jornada: solo existen después del escrutinio, y al público únicamente después de la publicación.

---

## Patrones de diseño

SecureBallot integra 16 patrones GoF: 5 creacionales, 7 estructurales y 4 de comportamiento. El documento `PATRONES_DE_SOFTWARE_PLATAFORMA_DE_VOTACIÓN_ELECTRONICA.docx` los explica en detalle, con sus diagramas UML.

- **Creacionales y estructurales:** se implementaron por semanas en sus carpetas (`SemanaXX_*`), cada una con sus pruebas y, salvo `Semana04_PFM/` y `Semana05_builder/`, con su `README.md`. La plataforma los **reutiliza sin modificar su código**: el backend les entrega colaboradores persistentes (por ejemplo, una urna que escribe en SQLite) en lugar de los de memoria.
- **De comportamiento:** se implementaron directamente en el backend (`backend/dominio/`, `backend/eventos/`, `backend/validacion/`, `backend/importacion/`), cada uno con su diagrama `.puml` junto al código y su archivo de pruebas en `backend/__tests__/`.

### Creacionales

| Carpeta | Patrón | Uso en la plataforma |
|---|---|---|
| `Semana03/` | Singleton | `LoggerCentralizado` es el punto único de auditoría que usan los demás patrones; `backend/auditoria.js` lo conecta a la tabla `auditoria` (cadena de huellas por elección). Las demás clases Singleton de la carpeta (`ConfiguracionGlobal`, `PoolConexionesDB`, etc.) **no** se usan en la plataforma. |
| `Semana04_PFM/` | Factory Method | **No integrado.** Existe con sus pruebas, pero los reportes de la plataforma se generan con Decorator. |
| `Semana04_Abstract_Factory/` | Abstract Factory | `FabricaVotacionPresencial` y `FabricaVotacionVirtual` aportan autenticador, validador y emisor de comprobante del canal. La verificación presencial se marca solo después de que el servidor comprueba que quien habilita es jurado vigente de esa mesa. |
| `Semana05_builder/` | Builder | Arma el producto `Eleccion` con la configuración leída de la base al **duplicar** una elección. |
| `Semana05_Prototype/` | Prototype | Clona en profundidad ese producto para crear el nuevo borrador al **duplicar**. |

### Estructurales

| Carpeta | Patrón | Uso en la plataforma |
|---|---|---|
| `Semana07_Adapter/` | Adapter | Se usa la interfaz *Target* `VerificadorIdentidad`, implementada por `VerificadorPadronBD` sobre el padrón de la elección. El adaptador al padrón externo simulado (`VerificadorIdentidadAdapter`) **no** se usa, porque el padrón ahora es propio. |
| `Semana07_Bridge/` | Bridge | Tipos de notificación (código de verificación, resultados publicados) combinados con un nuevo implementador, `CanalSMSSimulado`, que es el transporte simulado. |
| `Semana08_Composite/` | Composite | El escrutinio arma la estructura de la elección como árbol de `UnidadElectoral` con una hoja nueva, `MesaPersistida`, que lee sus conteos de la base, y consolida por unidad. |
| `Semana08_Decorator/` | Decorator | Reportes de resultados con encabezado, firmante, marca de agua y observaciones. |
| `Semana09_Facade/` | Facade | `ProcesoVotacionFacade` orquesta cada voto (padrón, autenticación, un voto por persona, validación, depósito y comprobante) dentro de **una transacción**: el depósito y la participación se confirman juntos o ninguno. |
| `Semana10_Flyweight/` | Flyweight | El tarjetón comparte una instancia por candidato (`FabricaCandidatos` + `Tarjeton`). |
| `Semana10_Proxy/` | Proxy | Consulta de resultados: protección (rol y fase), caché y creación diferida sobre la foto del escrutinio; `ServicioResultadosReal` consolida el Composite al escrutar. |

### De comportamiento

| Ubicación | Patrón | Uso en la plataforma |
|---|---|---|
| `backend/dominio/estados-eleccion.js`, `ciclo-vida-eleccion.js` | State | Ciclo de vida de la elección. Cada estado (`EstadoBorrador` … `EstadoCancelada`) declara sus transiciones, las operaciones que ofrece a cada rol y si es editable, recibe votos o tiene resultados. `CicloVidaEleccion.transitar()` es el único punto que cambia el estado: lo valida (409 `TRANSICION_NO_PERMITIDA`), lo guarda y lo audita. Lo consultan los permisos, los servicios, la votación y los resultados. |
| `backend/eventos/publicador-eventos.js`, `observadores.js` | Observer | Dos eventos con interesados reales: `CONFIGURACION_MODIFICADA` (el observador `InvalidadorRevision` devuelve a borrador una elección configurada que se modifica) y `MESA_CERRADA` (`CierreAutomaticoEleccion` cierra la elección al cerrarse la última mesa). La notificación es síncrona, solo dentro de la transacción de la operación (si un observador falla, todo se revierte), sin suscripciones duplicadas y con reentrada limitada. Las suscripciones se crean en `crearServicios()` (`backend/app.js`). |
| `backend/validacion/cadena-voto.js` | Chain of Responsibility | Validación previa del voto y de la solicitud de código: 10 eslabones de una sola condición cada uno, combinados en 3 cadenas (voto presencial, 9 eslabones; voto virtual, 7; solicitud de código, 4). Conservan los códigos, estados HTTP y mensajes; no auditan ni escriben. Después de la cadena actúa la Facade. |
| `backend/importacion/importacion-tabular.js`, `importacion-padron.js`, `importacion-estructura.js` | Template Method | `ImportacionTabular.importar()` fija los pasos de la importación (autorizar, validar lote y filas, vista previa, guardar, auditar y notificar) en una sola transacción; `ImportacionPadron` e `ImportacionEstructura` definen los pasos que varían. El método plantilla no puede redefinirse en ninguna subclase. |

Los otros siete patrones de comportamiento del catálogo (Command, Interpreter, Iterator, Mediator, Memento, Strategy y Visitor) se evaluaron y **no se implementaron**; el documento Word explica por qué.

---

## Arquitectura y estructura del proyecto

Frontend en React (Vite) y backend en Node.js sin framework HTTP, con SQLite. El backend sirve la interfaz compilada y la API en el mismo puerto.

```
SecureBallot/
├── Semana03/ … Semana10_Proxy/     Patrones (código original, sin modificar)
├── backend/
│   ├── server.js                   Arranque, administrador inicial y cierre ordenado
│   ├── app.js                      Servidor HTTP, sesión, CSRF, contexto de auditoría, estáticos
│   ├── rutas/index.js              Rutas de la API (/api/...)
│   ├── auditoria.js                Auditoría persistente encadenada (conecta el Singleton)
│   ├── sesiones.js, identidad.js   Sesiones de operadores e identidad de cada petición
│   ├── dominio/                    Estados de la elección (State), reglas y permisos por elección
│   ├── eventos/                    Publicador de eventos y observadores (Observer)
│   ├── validacion/                 Cadena de validación del voto (Chain of Responsibility)
│   ├── importacion/                Importación del padrón y de la estructura (Template Method)
│   ├── servicios/                  Elecciones, estructura, candidatos, votantes, operadores, personal,
│   │                               votación (Facade, Flyweight, Bridge) y escrutinio (Composite, Proxy, Decorator)
│   ├── bd/conexion.js              Conexión, migraciones y transacciones
│   ├── bd/migraciones/             Esquema y triggers de integridad (001), índices (002)
│   └── __tests__/                  Pruebas de la API, de los servicios y de los patrones de comportamiento
├── frontend/
│   ├── src/paginas/                Páginas públicas, de operadores y de cada elección
│   ├── src/componentes/            Componentes de la interfaz
│   ├── src/api/, src/estado/       Cliente HTTP, endpoints, sesión y elección actual
│   └── tests/                      Pruebas de la interfaz (Vitest)
└── mediciones/escala.js            Medición de escala
```

---

## Pruebas

```bash
npm test                         # Jest: patrones + backend (desde la raíz)
npm --prefix frontend test       # Vitest: interfaz
npx jest Semana10_Proxy          # una sola carpeta
```

En el estado actual (ejecución del 4 de diciembre de 2026): **217 pruebas en 21 suites con Jest** y **15 pruebas de interfaz con Vitest**, todas pasando. Jest reúne:

- las pruebas de los 12 patrones creacionales y estructurales en sus carpetas (125 pruebas, 14 suites);
- las de los 4 patrones de comportamiento en `backend/__tests__/patron-*.test.js` (State 11, Observer 14, Chain of Responsibility 19, Template Method 12), que incluyen pruebas de equivalencia con la implementación anterior;
- las de la plataforma: `api.test.js` (25), `estaticos.test.js` (9) y `estructura-escala.test.js` (2).

Las pruebas del backend recorren el ciclo completo contra el servidor real con SQLite en un archivo temporal: cuentas y contraseña temporal, configuración, importación con errores, permisos por elección, bloqueos de la API y de los triggers, votación por ambos canales, excepciones con justificación, escrutinio, publicación, auditoría y **persistencia tras reiniciar el servidor**. Las pruebas no usan ni crean la base de `datos/`.

`frontend/package.json` conserva los scripts `test:unidad`, `test:integracion` y `test:aceptacion` de una etapa anterior; hacen referencia a archivos de prueba que ya no existen y no deben usarse. El script válido es `npm test`.

---

## Mediciones de rendimiento

`mediciones/escala.js` construye una elección grande con los **servicios reales y SQLite en archivo, sin pasar por HTTP**, y mide cada fase:

```bash
npm run medir:escala -- 5000 500000 50000     # mesas, votantes, votos
```

**Entorno:** portátil con AMD Ryzen 5 2500U, Windows 11, Node v24.15.0, disco local, un solo proceso.

**Condiciones:** estructura departamento → municipio → puesto → mesa (10 mesas por puesto); padrón con mesa asignada, importado en lotes de 50 000; un **único jurado asignado a todas las mesas**; solo votos presenciales emitidos uno tras otro (una transacción por voto); sin tráfico concurrente ni red.

Resultado con 5 000 mesas, 500 000 votantes y 50 000 votos (`mediciones/resultado-escala.txt`):

| Fase | Tiempo | Ritmo |
|---|---:|---:|
| Importar estructura (5 000 mesas) | 0,12 s | ≈ 40 900 mesas/s |
| Importar padrón (500 000 votantes) | 54 s | ≈ 9 200 votantes/s |
| Asignar jurado a 5 000 mesas | 25,7 s | ≈ 190 asignaciones/s |
| Revisar e iniciar | 1,1 s | — |
| 50 000 votos presenciales (Facade, transacción por voto) | 96,6 s | ≈ 520 votos/s |
| Cerrar 5 000 mesas | 8,8 s | ≈ 570 mesas/s |
| Escrutinio (actas + consolidado + foto) | 0,7 s | — |
| Consulta de resultados (primera / en caché) | 35 ms / 12 ms | — |
| Verificar cadena de auditoría (60 024 entradas) | 1,8 s | — |
| Página del padrón filtrada por participación | 0,73 s | — |

Escrutinio consistente, 50 000 votos escrutados, cadena íntegra; base de datos de ≈ 96 MiB.

**Cómo leer estos números.**
- Son de **este equipo** y no son una garantía para otra infraestructura.
- La asignación de jurados aparece lenta porque un solo jurado acumula 5 000 asignaciones; con un jurado por mesa (lo habitual) cada asignación consulta muchas menos filas.
- En pruebas más pequeñas (500 mesas, 20 000 votantes) el ritmo de voto fue de unos 1 000 votos/s; baja a unos 520/s con una base de 500 000 votantes.
- Las mediciones permitieron detectar y corregir cuellos de botella (índices de la migración `002-indices.sql` y caché de sentencias preparadas): la página del padrón filtrada pasó de 6,3 s a 25 ms y el cierre de mesas de 58 a 570 mesas/s.
- No se midió la capa HTTP, la concurrencia de muchos usuarios ni el canal virtual a escala.

Aparte, `node --expose-gc Semana10_Flyweight/medir-memoria.js 50000` mide el ahorro de memoria del Flyweight en el tarjetón.

---

## Limitaciones

- **SMS simulado.** No hay proveedor de mensajería: los mensajes se guardan en la base y se leen en la página **Teléfono simulado** (se conservan una hora). Cualquiera que conozca el número registrado puede leer su bandeja; con un proveedor real, solo el titular del teléfono lo recibiría.
- **Servidor único y SQLite.** Un solo proceso y un solo archivo de base, con escrituras serializadas (una transacción a la vez). Esto limita el ritmo de votación a lo medido en el equipo donde se ejecute; una elección nacional con picos de miles de votos por segundo requeriría otra arquitectura (escrituras distribuidas, varios nodos, alta disponibilidad). **No se afirma soporte para elecciones nacionales.**
- **Alcance de las pruebas de escala.** Secuenciales, sin HTTP, sin concurrencia y con un solo jurado (ver arriba).
- **Fechas de inscripción y preparación.** Se validan en orden y se muestran, pero no restringen todavía qué operaciones se permiten en cada periodo; la apertura y el cierre sí controlan la votación.
- **Notificaciones.** Solo existe el aviso por SMS simulado; no se envían correos ni notificaciones push.
- **Sin urna cifrada ni custodia de claves.** La integridad se apoya en el servidor, los triggers, la foto del escrutinio y la cadena de auditoría; un administrador con acceso directo al servidor y a la base sigue siendo un punto de confianza.
- **Anonimato no absoluto.** La participación guarda mesa y hora de cada votante; en una mesa con un solo votante, el resultado de esa mesa revela su opción.
- **Cabecera tras importar.** Si una importación del padrón o de la estructura devuelve a borrador una elección configurada, la cabecera de la elección sigue mostrando «Configurada» hasta recargar la página; el servidor ya tiene el estado correcto.
- **Sin certificación.** No hay auditoría de seguridad externa, pruebas de penetración ni cumplimiento normativo electoral. Es un proyecto académico: **no debe usarse ni presentarse como sistema para elecciones oficiales reales.**
