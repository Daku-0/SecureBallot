# Backend — API de SecureBallot

Servidor HTTP en **Node.js puro** (módulo `http`, sin framework) con persistencia en **SQLite** mediante `node:sqlite`. Expone la API `/api/...` y, si existe `frontend/dist`, sirve también la interfaz compilada en el mismo puerto. Toda regla de negocio, permiso y validación se decide aquí; el frontend solo la presenta.

La visión general del proyecto (funcionalidades, recorrido de una elección, mediciones y limitaciones) está en el [README principal](../README.md).

## Ejecutar

Desde la raíz del proyecto:

```bash
npm start                        # node backend/server.js → http://localhost:3001
npm test                         # Jest: patrones + backend (217 pruebas, 21 suites)
npx jest backend                 # solo las pruebas de esta carpeta
```

| Variable | Efecto | Por defecto |
|---|---|---|
| `PORT` | Puerto del servidor | `3001` |
| `SB_BD` | Archivo de la base de datos | `datos/secureballot.db` |
| `SB_ADMIN_CLAVE` | Contraseña inicial de `admin` en la primera ejecución (si falta, se genera y se imprime una vez) | — |
| `SB_SMS_SIMULADO` | `no` desactiva el buzón del teléfono simulado (`GET /api/sms-simulado`) | activo |

`backend/config-entorno.js` completa, solo para desarrollo, las variables que exige la clase `ConfiguracionGlobal` de `Semana03/`; la plataforma no usa esa clase.

## Organización

| Ruta | Contenido |
|---|---|
| `server.js` | Arranque, aviso del administrador inicial y cierre ordenado |
| `app.js` | Servidor HTTP: enrutado, sesión, token anti-CSRF, contexto de auditoría, archivos estáticos y traducción de errores. `crearServicios()` es la raíz de composición (crea los servicios y las suscripciones de Observer) |
| `rutas/index.js` | Tabla de rutas de la API; cada ruta delega en un servicio |
| `sesiones.js`, `identidad.js` | Sesiones de operadores (cookie `HttpOnly`/`SameSite=Strict`, CSRF, inactividad, bloqueo por intentos) e identidad de cada petición. Sin sesión, la persona es un votante anónimo; las antiguas cabeceras `x-rol`/`x-usuario` se rechazan |
| `auditoria.js` | Auditoría persistente encadenada con huellas; conecta el Singleton `LoggerCentralizado` |
| `notificacion-codigo.js` | `NotificacionCodigoVerificacion`, nueva abstracción refinada del Bridge para el código del voto virtual |
| `http-utils.js` | `HttpError`, lectura de JSON con límite de tamaño y respuestas |
| `bd/conexion.js` | Conexión SQLite (WAL), migraciones automáticas, transacciones y caché de sentencias |
| `bd/migraciones/` | `001-esquema.sql` (tablas y *triggers* de integridad) y `002-indices.sql` |
| `dominio/` | `estados-eleccion.js` y `ciclo-vida-eleccion.js` (State), `ciclo-vida.js` (condiciones para configurar e iniciar), `permisos.js` (acciones por rol) y `reglas.js` (reglas configurables) |
| `eventos/` | `publicador-eventos.js` y `observadores.js` (Observer) |
| `validacion/` | `cadena-voto.js` (Chain of Responsibility) |
| `importacion/` | `importacion-tabular.js`, `importacion-padron.js` e `importacion-estructura.js` (Template Method) |
| `servicios/` | `elecciones`, `estructura`, `candidatos`, `votantes`, `operadores`, `personal`, `votacion`, `escrutinio` y utilidades comunes (`comun.js`) |
| `__tests__/` | Pruebas de la API, de los archivos estáticos, de escala y de los cuatro patrones de comportamiento |

Los diagramas UML de los patrones de comportamiento (`diagrama-uml-*.puml`) están junto a su código.

## Persistencia SQLite

- Un solo archivo (`SB_BD`); la base y sus migraciones se crean al arrancar.
- Cada operación que modifica se ejecuta en una transacción.
- Los *triggers* de `001-esquema.sql` refuerzan la integridad aunque se salte la API: grafo de transiciones de la elección, bloqueo de configuración, estructura, candidatos y padrón tras el inicio, conteos que solo suman de a uno, y participación, comprobantes, escrutinio y auditoría sin modificación ni borrado. Si un *trigger* rechaza un cambio, la API responde 409.

## Patrones integrados

**Reutilizados de las carpetas de la raíz** (sin modificar su código):

| Patrón | Dónde se usa |
|---|---|
| Singleton (`Semana03`) | `auditoria.js` conecta `LoggerCentralizado` a la auditoría persistente; `servicios/votacion.js` registra cada voto con él. `ConfiguracionGlobal` y `PoolConexionesDB` no se usan |
| Abstract Factory (`Semana04_Abstract_Factory`) | `servicios/votacion.js`: `FabricaVotacionPresencial` o `FabricaVotacionVirtual` según el canal |
| Builder + Prototype (`Semana05_builder`, `Semana05_Prototype`) | `servicios/elecciones.js`: duplicar una elección |
| Adapter (`Semana07_Adapter`) | `VerificadorPadronBD` implementa el Target `VerificadorIdentidad` sobre el padrón real |
| Bridge (`Semana07_Bridge`) | `CanalSMSSimulado` (canal) con `NotificacionCodigoVerificacion` y `NotificacionResultadoPublicado` |
| Composite (`Semana08_Composite`) | `servicios/escrutinio.js`: árbol de `UnidadElectoral` con hojas `MesaPersistida` |
| Decorator (`Semana08_Decorator`) | `servicios/escrutinio.js`: reporte de resultados |
| Facade (`Semana09_Facade`) | `servicios/votacion.js`: `ProcesoVotacionFacade` emite cada voto y cierra mesas |
| Flyweight (`Semana10_Flyweight`) | `servicios/votacion.js`: tarjetón con `FabricaCandidatos` y `Tarjeton` |
| Proxy (`Semana10_Proxy`) | `servicios/escrutinio.js`: protección, caché y creación diferida de los resultados |

Factory Method (`Semana04_PFM`) no se usa en el backend.

**De comportamiento, implementados en el backend:**

| Patrón | Código | Aplicación |
|---|---|---|
| State | `dominio/estados-eleccion.js`, `dominio/ciclo-vida-eleccion.js` | Ciclo de vida de la elección; `CicloVidaEleccion.transitar()` es el único punto que cambia el estado |
| Observer | `eventos/` | `CONFIGURACION_MODIFICADA` → `InvalidadorRevision`; `MESA_CERRADA` → `CierreAutomaticoEleccion`. Notificación síncrona dentro de la transacción |
| Chain of Responsibility | `validacion/cadena-voto.js` | 10 eslabones en 3 cadenas: voto presencial, voto virtual y solicitud de código; se ejecuta antes de la Facade |
| Template Method | `importacion/` | `ImportacionTabular.importar()` con `ImportacionPadron` e `ImportacionEstructura`; la usan `servicios/votantes.js` y `servicios/estructura.js` |

## API

Todas las respuestas son JSON. Las operaciones de operadores requieren sesión y, si modifican, el token anti-CSRF (`X-CSRF-Token`). Cada operación sobre una elección se vuelve a autorizar según los roles de la persona en esa elección y el estado de la elección.

| Grupo | Rutas |
|---|---|
| Sesión | `GET/POST /api/sesion`, `POST /api/sesion/cerrar`, `POST /api/sesion/contrasena` |
| Operadores (administrador de la plataforma) | `GET/POST /api/operadores`, `PUT /api/operadores/:op`, `POST /api/operadores/:op/contrasena`, `GET /api/auditoria/plataforma` |
| Elecciones y ciclo de vida | `GET/POST /api/elecciones`, `GET/PUT /api/elecciones/:id`, `POST /api/elecciones/:id/` + `configurar`, `borrador`, `iniciar`, `cerrar`, `escrutinio`, `publicar`, `notificar`, `cancelar`, `archivar`, `duplicar` |
| Estructura | `GET /api/elecciones/:id/estructura`, `GET/POST /api/elecciones/:id/mesas`, `PUT/DELETE /api/elecciones/:id/mesas/:mesa`, `POST /api/elecciones/:id/mesas/:mesa/cerrar`, `POST /api/elecciones/:id/nodos`, `PUT/DELETE /api/elecciones/:id/nodos/:nodo`, `POST /api/elecciones/:id/estructura/importar` |
| Candidatos | `GET/POST /api/elecciones/:id/candidatos`, `PUT /api/elecciones/:id/candidatos/:c`, `POST /api/elecciones/:id/candidatos/:c/estado`, `POST /api/elecciones/:id/candidatos-orden` |
| Padrón | `GET/POST /api/elecciones/:id/votantes`, `PUT/DELETE /api/elecciones/:id/votantes/:v`, `POST /api/elecciones/:id/votantes/:v/inhabilitar`, `POST /api/elecciones/:id/votantes-importar`, `GET /api/elecciones/:id/participacion` |
| Personal | `GET/POST /api/elecciones/:id/personal`, `POST /api/elecciones/:id/personal/:a/retirar`, `GET /api/elecciones/:id/operadores-disponibles` |
| Votación | `GET /api/elecciones/:id/tarjeton`, `POST /api/elecciones/:id/otp` (código virtual), `POST /api/elecciones/:id/votos` |
| Resultados y auditoría | `GET /api/elecciones/:id/resultados`, `POST /api/elecciones/:id/reporte`, `GET /api/elecciones/:id/auditoria` |
| Público (sin sesión) | `GET /api/publico/elecciones`, `GET /api/publico/elecciones/:id`, `GET /api/publico/elecciones/:id/resultados`, `GET /api/comprobantes/:codigo`, `GET /api/sms-simulado?telefono=` |

Las importaciones (`estructura/importar` y `votantes-importar`) trabajan en dos pasos: sin `confirmar` devuelven la vista previa sin guardar nada.

## Pruebas

`npm test` desde la raíz ejecuta Jest sobre los patrones y el backend: **217 pruebas en 21 suites, todas aprobadas** (4 de diciembre de 2026). En esta carpeta:

| Archivo | Pruebas | Qué cubre |
|---|---:|---|
| `api.test.js` | 25 | Ciclo completo contra el servidor real con SQLite en archivo temporal: cuentas, configuración, importación, permisos, *triggers*, votación por ambos canales, escrutinio, publicación, auditoría y persistencia tras reiniciar |
| `estaticos.test.js` | 9 | Servicio de la interfaz compilada |
| `estructura-escala.test.js` | 2 | Importación de estructura con muchas mesas |
| `patron-state.test.js` | 11 | State, incluida la equivalencia con las reglas anteriores en 256 casos |
| `patron-observer.test.js` | 14 | Publicador aislado y observadores contra la base real |
| `patron-cadena.test.js` | 19 | Eslabones, cadenas y equivalencia con la validación anterior en 23 040 combinaciones |
| `patron-template.test.js` | 12 | Método plantilla, atomicidad, equivalencia y extensibilidad |

Las pruebas no usan ni crean la base de `datos/`.

## Límites

- El transporte SMS es simulado: los mensajes se guardan en la base y se leen en `GET /api/sms-simulado`.
- Un solo proceso y un solo archivo SQLite con escrituras serializadas; ver las mediciones y limitaciones en el README principal.
