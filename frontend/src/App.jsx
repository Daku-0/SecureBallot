import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { SesionProvider, useSesion } from './estado/sesion.jsx';
import { EleccionProvider } from './estado/eleccion.jsx';
import { inicioDe } from './rutas.js';
import Credencial from './componentes/Credencial.jsx';
import Navegacion from './componentes/Navegacion.jsx';
import AvisoSesion from './componentes/AvisoSesion.jsx';
import VistaProtegida from './componentes/VistaProtegida.jsx';
import VerificacionSesion from './componentes/VerificacionSesion.jsx';
import Marca from './componentes/marco/Marca.jsx';
import Icono from './componentes/marco/Iconos.jsx';
import { etiquetaDeRol } from './contexto.js';
import NoEncontrada from './paginas/NoEncontrada.jsx';
import Cuenta from './paginas/Cuenta.jsx';
import Operadores from './paginas/Operadores.jsx';
import Elecciones from './paginas/Elecciones.jsx';
import MarcoEleccion from './paginas/eleccion/MarcoEleccion.jsx';
import Resumen from './paginas/eleccion/Resumen.jsx';
import Configuracion from './paginas/eleccion/Configuracion.jsx';
import Estructura from './paginas/eleccion/Estructura.jsx';
import Candidatos from './paginas/eleccion/Candidatos.jsx';
import Padron from './paginas/eleccion/Padron.jsx';
import Personal from './paginas/eleccion/Personal.jsx';
import Jornada from './paginas/eleccion/Jornada.jsx';
import MiMesa from './paginas/eleccion/MiMesa.jsx';
import Resultados from './paginas/eleccion/Resultados.jsx';
import Auditoria from './paginas/eleccion/Auditoria.jsx';
import Votar from './paginas/Votar.jsx';
import ElegirEleccion from './paginas/publico/ElegirEleccion.jsx';
import ConsultaPublica from './paginas/publico/ConsultaPublica.jsx';
import ResultadoPublico from './paginas/publico/ResultadoPublico.jsx';
import Comprobante from './paginas/publico/Comprobante.jsx';
import TelefonoSimulado from './paginas/publico/TelefonoSimulado.jsx';

function Inicio() {
  const { sesion, cargando } = useSesion();
  if (cargando) return <VerificacionSesion />;
  return <Navigate to={inicioDe(sesion)} replace />;
}

const operador = (titulo, elemento, soloAdminPlataforma = false) => (
  <VistaProtegida titulo={titulo} soloAdminPlataforma={soloAdminPlataforma}>{elemento}</VistaProtegida>
);

function Rutas() {
  const { sesion } = useSesion();
  // Con una contraseña temporal, lo único disponible es cambiarla
  if (sesion.autenticado && sesion.debeCambiarContrasena) return <Cuenta obligatorio />;
  return (
    <Routes>
      <Route path="/" element={<Inicio />} />
      <Route path="/votar" element={<ElegirEleccion />} />
      <Route path="/votar/:id" element={<Votar />} />
      <Route path="/consultar" element={<ConsultaPublica />} />
      <Route path="/consultar/:id" element={<ResultadoPublico />} />
      <Route path="/comprobante" element={<Comprobante />} />
      <Route path="/telefono" element={<TelefonoSimulado />} />
      <Route path="/cuenta" element={operador('Mi cuenta', <Cuenta />)} />
      <Route path="/operadores" element={operador('Operadores', <Operadores />, true)} />
      <Route path="/elecciones" element={operador('Elecciones', <Elecciones />)} />
      <Route path="/elecciones/:id" element={operador('Elección', <EleccionProvider><MarcoEleccion /></EleccionProvider>)}>
        <Route index element={<Resumen />} />
        <Route path="configuracion" element={<Configuracion />} />
        <Route path="estructura" element={<Estructura />} />
        <Route path="candidatos" element={<Candidatos />} />
        <Route path="padron" element={<Padron />} />
        <Route path="personal" element={<Personal />} />
        <Route path="jornada" element={<Jornada />} />
        <Route path="mi-mesa" element={<MiMesa />} />
        <Route path="votar" element={<Votar presencial />} />
        <Route path="resultados" element={<Resultados />} />
        <Route path="auditoria" element={<Auditoria />} />
      </Route>
      <Route path="*" element={<NoEncontrada />} />
    </Routes>
  );
}

const PIE = 'Plataforma académica de gestión electoral. El envío de SMS es simulado: no hay proveedor de mensajería.';
const INICIALES = (usuario) => String(usuario || '').replace(/[^a-z0-9]/gi, '').slice(0, 2) || '··';

function OperadorActual() {
  const { sesion } = useSesion();
  return (
    <div className="operador-actual" aria-hidden="true">
      <span className="avatar">{INICIALES(sesion.usuario)}</span>
      <span className="operador-texto" data-usuario={sesion.nombre || sesion.usuario} data-rol={etiquetaDeRol(sesion.rol)} />
    </div>
  );
}

/**
 * Dos entornos visuales sobre las MISMAS rutas: público (cabecera azul marino) y
 * operadores (barra lateral). La protección de cada vista está en el servidor.
 */
function Marco() {
  const { sesion } = useSesion();
  const operadorActivo = sesion.autenticado;
  return (
    <div className={operadorActivo ? 'espacio espacio-operador' : 'espacio espacio-publico'}>
      <a className="saltar" href="#contenido">Saltar al contenido</a>
      {operadorActivo ? (
        <aside className="lateral">
          <Marca subtitulo="Gestión electoral" />
          <Navegacion variante="lateral" />
          <div className="tarjeta-sesion"><Credencial /></div>
          <p className="lateral-pie">{PIE}</p>
        </aside>
      ) : (
        <header className="cabecera-publica">
          <div className="cabecera-publica-interior">
            <Marca />
            <Navegacion variante="superior" />
            <Credencial />
          </div>
        </header>
      )}
      <div className="principal">
        {operadorActivo && (
          <header className="barra-superior">
            <div className="estado-eleccion"><span className="estado-eleccion-nombre">SecureBallot · plataforma de gestión electoral</span></div>
            <OperadorActual />
          </header>
        )}
        <AvisoSesion />
        <main className={operadorActivo ? 'contenido contenido-operador' : 'contenido contenido-publico'} id="contenido" tabIndex={-1}>
          <Rutas />
        </main>
        {!operadorActivo && (
          <footer className="pie">
            <span className="pie-candado" aria-hidden="true"><Icono nombre="candado" /></span>
            {PIE}
          </footer>
        )}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <SesionProvider>
        <Marco />
      </SesionProvider>
    </BrowserRouter>
  );
}
