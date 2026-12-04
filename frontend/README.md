# Frontend — Interfaz de SecureBallot (React + Vite)

Aplicación de una sola página en **React 18** con **React Router 7**, construida con **Vite**. Consume la API del backend y no contiene reglas de negocio: los permisos, las validaciones, el ciclo de vida de la elección y los conteos los decide el servidor, y la interfaz solo los presenta. La visión general del proyecto está en el [README principal](../README.md).

## Requisitos

Node **22.22.2 o superior** (`engines` de `package.json`) con npm.

## Comandos

Desde esta carpeta (`frontend/`):

```bash
npm install
npm run dev        # servidor de desarrollo en http://localhost:5173
npm run build      # genera dist/, que sirve el backend
npm run preview    # vista previa de dist/ con Vite
npm test           # Vitest: 15 pruebas
```

Desde la raíz se pueden usar los equivalentes `npm --prefix frontend install`, `npm run build:frontend` y `npm --prefix frontend test`.

- **Desarrollo:** con el backend arrancado (`npm start` en la raíz, puerto 3001), `npm run dev` reenvía `/api` a `http://localhost:3001` (ver `vite.config.js`).
- **Producción:** `npm run build` y después `npm start` en la raíz; el backend sirve la aplicación y la API en <http://localhost:3001>.
- **Configuración:** la variable opcional `VITE_API_URL` cambia la dirección base de la API (por defecto, el mismo origen).
- Los scripts `test:unidad`, `test:integracion` y `test:aceptacion` de `package.json` son de una etapa anterior y hacen referencia a archivos de prueba que ya no existen; el script válido es `npm test`.

## Estructura

| Ruta | Contenido |
|---|---|
| `src/main.jsx`, `src/App.jsx` | Arranque y rutas de la aplicación |
| `src/rutas.js` | Mapa de navegación: secciones públicas, de operadores y de cada elección según los roles de la persona en esa elección y las acciones que declara el servidor |
| `src/api/` | `cliente.js` (cliente HTTP), `endpoints.js`, `errores.js` y `rechazos-voto.js` (mensajes de los rechazos) |
| `src/estado/` | `sesion.jsx` (sesión del operador), `eleccion.jsx` (elección que se gestiona), `useCarga.js` y `useOperacion.js` |
| `src/paginas/` | Páginas públicas (`publico/`), de operadores y de cada elección (`eleccion/`) |
| `src/componentes/` | Componentes reutilizables: tarjetón, pasos del voto, conteo con rayitas, confirmaciones, filtros de la bitácora, marco de página |
| `src/utilidades/archivos.js` | Lectura de CSV (separador `,` o `;`) y Excel `.xlsx` (`read-excel-file`) para las importaciones |
| `tests/` | Pruebas de la interfaz (`ui.vtest.jsx`) y sus ayudas |

## Pantallas

**Públicas (sin sesión):**

| Ruta | Pantalla |
|---|---|
| `/votar`, `/votar/:id` | Elegir la elección y votar por el canal virtual: documento, código por SMS simulado, tarjetón, revisión y comprobante |
| `/consultar`, `/consultar/:id` | Elecciones iniciadas y resultados cuando están publicados |
| `/comprobante` | Verificar un comprobante anónimo |
| `/telefono` | Teléfono simulado: los SMS enviados a un número |

**De operadores (con sesión):**

| Ruta | Pantalla |
|---|---|
| `/elecciones` | Lista de elecciones y creación de una nueva |
| `/operadores` | Cuentas de operadores (solo administrador de la plataforma) |
| `/cuenta` | Datos de la sesión y cambio de contraseña (obligatorio con una contraseña temporal) |
| `/elecciones/:id` | Resumen: revisión de la configuración y transiciones que el servidor permite |
| `…/configuracion`, `…/estructura`, `…/candidatos`, `…/padron`, `…/personal` | Configuración de la elección; la estructura y el padrón admiten importación con vista previa |
| `…/jornada` | Seguimiento de la participación y cierre de mesas |
| `…/mi-mesa`, `…/votar` | Mesa del jurado y habilitación del voto presencial |
| `…/resultados` | Escrutinio, actas, resultados, reportes y publicación |
| `…/auditoria` | Bitácora y verificación de la cadena de huellas |

Las secciones de una elección se muestran según los roles de la persona **en esa elección**; el servidor vuelve a autorizar cada operación.

## Comunicación con la API

- La identidad la da la cookie de sesión `HttpOnly`, que gestiona el navegador; el cliente nunca declara su rol ni su usuario.
- Con sesión, las peticiones que modifican llevan el token anti-CSRF (`X-CSRF-Token`).
- Todas las respuestas se normalizan a `{ ok, status, codigo, motivo, mensaje, datos }`; un fallo de red se traduce en `SIN_CONEXION`.
- Si el servidor indica que la sesión ya no es válida, la aplicación pide iniciar sesión de nuevo.

## Pruebas

`npm test` ejecuta **15 pruebas** de Vitest (`tests/ui.vtest.jsx`, entorno `jsdom`), todas aprobadas el 4 de diciembre de 2026. Usan una API simulada (`tests/ayudas.js` sustituye `fetch`), por lo que no necesitan el backend. Cubren el voto virtual, el teléfono simulado, la verificación de comprobantes, el cambio de contraseña temporal, la creación de una elección, las secciones según el rol, la importación con vista previa y utilidades como la lectura de CSV y las rayitas. Los archivos usan la extensión `.vtest.jsx` para que el Jest de la raíz no los ejecute.

## Decisiones de diseño

- El tarjetón usa botones de radio nativos: funciona con teclado y lectores de pantalla.
- Depositar exige un paso de revisión porque el voto es irreversible.
- Hasta 60 votos por opción se dibujan como rayitas; por encima, como barra proporcional.
- Respeta la reducción de movimiento (`prefers-reduced-motion`).

## Limitación conocida

Si una importación del padrón o de la estructura devuelve a borrador una elección configurada, la cabecera de la elección sigue mostrando «Configurada» hasta recargar la página; el servidor ya tiene el estado correcto.
