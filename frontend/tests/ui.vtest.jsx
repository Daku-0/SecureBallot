import { describe, test, expect } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App.jsx';
import Rayitas from '../src/componentes/Rayitas.jsx';
import { crearCliente } from '../src/api/cliente.js';
import { parsearCsv } from '../src/utilidades/archivos.js';
import { mensajeDeRechazo } from '../src/api/rechazos-voto.js';
import { simularApi, ANONIMA, sesionDe, ok, ELECCION, TARJETON } from './ayudas.js';

function abrir(ruta) {
  window.history.pushState({}, '', ruta);
  return render(<App />);
}
const conSesion = (sesion, extra = {}) => ({ 'GET /api/sesion': { json: sesion }, ...extra });

describe('Entorno público', () => {
  test('la portada muestra las elecciones que reciben votos (datos reales del servidor)', async () => {
    simularApi(conSesion(ANONIMA, { 'GET /api/publico/elecciones': ok({ elecciones: [{ ...ELECCION, estado: 'EN_CURSO' }, { ...ELECCION, id: 8, nombre: 'Otra', estado: 'PUBLICADA' }] }) }));
    abrir('/votar');
    expect(await screen.findByText('1 elección recibiendo votos')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Consejo Estudiantil' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Otra' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Votar en línea/ })).toHaveAttribute('href', '/votar/7');
  });

  test('voto virtual: pide el código (sin verlo en la respuesta), vota por id de opción y muestra el comprobante', async () => {
    const llamadas = simularApi(conSesion(ANONIMA, {
      'GET /api/publico/elecciones/7': ok({ ...ELECCION, estado: 'EN_CURSO', urnaVirtual: { id: 9, abierta: true } }),
      'GET /api/elecciones/7/tarjeton': ok({ ...TARJETON, mesa: 'Urna virtual', mesaId: 9 }),
      'POST /api/elecciones/7/otp': ok({ venceEnMinutos: 5 }, 'Si el documento está habilitado, se envió un código'),
      'POST /api/elecciones/7/votos': { status: 201, json: { exito: true, datos: { comprobante: 'ABCD-EFGH', canal: 'VIRTUAL' } } },
    }));
    const u = userEvent.setup();
    abrir('/votar/7');
    await u.type(await screen.findByLabelText('Documento de identidad'), '1003');
    await u.click(screen.getByRole('button', { name: 'Enviar código' }));
    expect(await screen.findByRole('link', { name: 'teléfono simulado' })).toHaveAttribute('href', '/telefono');
    await u.type(screen.getByLabelText('Código de verificación'), '123456');
    await u.click(await screen.findByLabelText(/Luis Gómez/));
    await u.click(screen.getByRole('button', { name: 'Revisar voto' }));
    expect(screen.getByText(/Vas a depositar el voto por/)).toHaveTextContent('Luis Gómez');
    await u.click(screen.getByRole('button', { name: 'Depositar voto' }));
    expect(await screen.findByText('ABCD-EFGH')).toBeInTheDocument();
    expect(screen.queryByText(/Luis Gómez/)).not.toBeInTheDocument();
    expect(llamadas.find((l) => l.ruta === '/api/elecciones/7/votos').cuerpo).toMatchObject({ canal: 'virtual', documento: '1003', opcion: '12', otp: '123456' });
  });

  test('el teléfono simulado muestra los SMS del número indicado', async () => {
    simularApi(conSesion(ANONIMA, { 'GET /api/sms-simulado': ok({ mensajes: [{ texto: 'Tu codigo es 452498', recibido: '2026-12-04T12:00:00Z' }] }) }));
    const u = userEvent.setup();
    abrir('/telefono');
    await u.type(screen.getByLabelText('Teléfono'), '+573001110003');
    await u.click(screen.getByRole('button', { name: 'Ver mensajes' }));
    expect(await screen.findByText('Tu codigo es 452498')).toBeInTheDocument();
  });

  test('verificación de comprobante', async () => {
    simularApi(conSesion(ANONIMA, { 'GET /api/comprobantes/XREX-1': ok({ existe: true, eleccion: 'Consejo', mesa: 'Urna virtual' }) }));
    const u = userEvent.setup();
    abrir('/comprobante');
    await u.type(screen.getByLabelText('Código del comprobante'), 'XREX-1');
    await u.click(screen.getByRole('button', { name: 'Verificar' }));
    expect(await screen.findByText(/Comprobante válido/)).toHaveTextContent('Urna virtual');
  });
});

describe('Operadores', () => {
  test('con contraseña temporal solo se puede cambiarla', async () => {
    simularApi(conSesion(sesionDe('admin', { adminPlataforma: true, debeCambiarContrasena: true })));
    abrir('/elecciones');
    expect(await screen.findByRole('heading', { name: 'Cambia tu contraseña temporal' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Elecciones' })).not.toBeInTheDocument();
  });

  test('el administrador de la plataforma crea una elección y va a su configuración', async () => {
    const llamadas = simularApi(conSesion(sesionDe('admin', { adminPlataforma: true }), {
      'GET /api/elecciones': ok({ elecciones: [] }),
      'POST /api/elecciones': { status: 201, json: { exito: true, datos: { id: 7 } } },
      'GET /api/elecciones/7': ok({ ...ELECCION, accionesPermitidas: ['editarConfiguracion'] }),
    }));
    const u = userEvent.setup();
    abrir('/elecciones');
    await u.click(await screen.findByRole('button', { name: 'Nueva elección' }));
    await u.type(screen.getByLabelText('Nombre'), 'Consejo Estudiantil');
    await u.click(screen.getByRole('button', { name: 'Crear en borrador' }));
    expect(await screen.findByRole('heading', { name: 'Datos generales' })).toBeInTheDocument();
    expect(llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/api/elecciones').cuerpo).toMatchObject({ nombre: 'Consejo Estudiantil', modalidad: 'MIXTA' });
    expect(llamadas.find((l) => l.metodo === 'POST').cabeceras['X-CSRF-Token']).toBe('token-csrf');
  });

  test('las secciones de una elección dependen del rol EN esa elección', async () => {
    simularApi(conSesion(sesionDe('ana'), { 'GET /api/elecciones/7': ok({ ...ELECCION, estado: 'EN_CURSO', misRoles: ['JURADO'], misMesas: [{ id: 2, nombre: 'Mesa 1', estado: 'ABIERTA' }], accionesPermitidas: ['votarPresencial', 'cerrarMesa'] }) }));
    abrir('/elecciones/7/mi-mesa');
    const pestanas = await screen.findByRole('navigation', { name: 'Secciones de la elección' });
    expect(within(pestanas).getAllByRole('link').map((a) => a.textContent)).toEqual(['Resumen', 'Mi mesa']);
    expect(screen.getByRole('link', { name: 'Habilitar voto' })).toHaveAttribute('href', '/elecciones/7/votar?mesa=2');
  });

  test('con la elección iniciada, los candidatos se muestran sin controles de edición', async () => {
    simularApi(conSesion(sesionDe('admin', { adminPlataforma: true }), {
      'GET /api/elecciones/7': ok({ ...ELECCION, estado: 'EN_CURSO', accionesPermitidas: ['gestionarPersonal', 'cerrarEleccion'] }),
      'GET /api/elecciones/7/candidatos': ok({ candidatos: [{ id: 11, posicion: 1, nombre: 'Ana Pérez', lista: 'Verde', descripcion: '', estado: 'ACTIVA' }] }),
    }));
    abrir('/elecciones/7/candidatos');
    expect(await screen.findByText(/los candidatos y el tarjetón están protegidos/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Registrar candidato' })).not.toBeInTheDocument();
  });

  test('resumen: muestra la revisión y solo las transiciones que el servidor permite', async () => {
    const llamadas = simularApi(conSesion(sesionDe('admin', { adminPlataforma: true }), {
      'GET /api/elecciones/7': ok({ ...ELECCION, revision: { errores: ['No hay candidatos u opciones activas en el tarjetón.'], advertencias: [], lista: false }, accionesPermitidas: ['marcarConfigurada', 'cancelar', 'duplicar'] }),
      'POST /api/elecciones/7/configurar': { status: 409, json: { exito: false, codigo: 'CONFIGURACION_INCOMPLETA', mensaje: 'La configuración tiene problemas' } },
    }));
    const u = userEvent.setup();
    abrir('/elecciones/7');
    expect(await screen.findByText('No hay candidatos u opciones activas en el tarjetón.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Iniciar la elección' })).not.toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Marcar como configurada' }));
    expect(await screen.findByText('La configuración tiene problemas')).toBeInTheDocument();
    expect(llamadas.some((l) => l.ruta === '/api/elecciones/7/configurar')).toBe(true);
  });

  test('padrón: la importación pasa por la vista previa del servidor antes de confirmar', async () => {
    const llamadas = simularApi(conSesion(sesionDe('admin', { adminPlataforma: true }), {
      'GET /api/elecciones/7': ok({ ...ELECCION, accionesPermitidas: ['editarPadron', 'consultarPadron'] }),
      'GET /api/elecciones/7/votantes': ok({ total: 0, pagina: 1, tamano: 50, votantes: [] }),
      'GET /api/elecciones/7/mesas': ok({ mesas: [] }),
      'POST /api/elecciones/7/votantes-importar': ({ cuerpo }) => ok(cuerpo.confirmar
        ? { total: 2, nuevos: 1, actualizar: 0, omitir: 0, errores: 1, filasConError: [], muestra: [], confirmada: true }
        : { total: 2, nuevos: 1, actualizar: 0, omitir: 0, errores: 1, filasConError: [{ fila: 2, documento: 'x', nombre: 'Mal', errores: ['Documento: 4 a 20 letras'] }], muestra: [], confirmada: false }),
    }));
    const u = userEvent.setup();
    abrir('/elecciones/7/padron');
    const archivo = new File(['documento,nombre,telefono\n1001,María Rojas,+573001110001\nx,Mal,\n'], 'padron.csv', { type: 'text/csv' });
    await u.upload(await screen.findByLabelText('Archivo del padrón'), archivo);
    expect(await screen.findByText('Documento: 4 a 20 letras')).toBeInTheDocument();
    const confirmar = screen.getByRole('button', { name: 'Confirmar importación' });
    expect(confirmar).toBeDisabled();
    await u.click(screen.getByLabelText(/omitir las 1 con errores/));
    await u.click(confirmar);
    await waitFor(() => expect(llamadas.filter((l) => l.ruta === '/api/elecciones/7/votantes-importar').at(-1).cuerpo).toMatchObject({ confirmar: true, omitirErrores: true }));
    expect(llamadas[llamadas.findIndex((l) => l.ruta === '/api/elecciones/7/votantes-importar')].cuerpo.filas[0]).toEqual({ documento: '1001', nombre: 'María Rojas', telefono: '+573001110001' });
  });

  test('una vista de operadores sin sesión pide iniciar sesión', async () => {
    simularApi(conSesion(ANONIMA));
    abrir('/elecciones');
    expect(await screen.findByText(/Debes iniciar sesión como operador/)).toBeInTheDocument();
  });
});

describe('Utilidades', () => {
  test('CSV con punto y coma, comillas y saltos de línea entre comillas', () => {
    expect(parsearCsv('a;b\n"x;1";"línea\nnueva"\n')).toEqual([['a', 'b'], ['x;1', 'línea\nnueva']]);
  });
  test('rayitas: cuatro y una cruzada por cada cinco votos', () => {
    const { container } = render(<Rayitas votos={7} />);
    const grupos = container.querySelectorAll('svg.grupo');
    expect(grupos).toHaveLength(2);
    expect(grupos[0].querySelectorAll('line')).toHaveLength(5);
  });
  test('rechazos virtuales de padrón y código dan el mismo mensaje', () => {
    expect(mensajeDeRechazo('Autenticacion fallida (otp)', 'virtual')).toBe(mensajeDeRechazo('El documento no esta habilitado en el padron', 'virtual'));
  });
  test('un fallo de red se traduce en SIN_CONEXION', async () => {
    globalThis.fetch = async () => { throw new Error('red caída'); };
    expect(await crearCliente().get('/api/x')).toMatchObject({ ok: false, status: 0, codigo: 'SIN_CONEXION' });
  });
});
