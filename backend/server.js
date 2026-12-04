const path = require('path');
const { crearApp } = require('./app');

const PUERTO = Number(process.env.PORT) || 3001;
const { servidor, ctx, claveInicial } = crearApp({ carpetaEstatica: path.resolve(__dirname, '../frontend/dist') });

servidor.listen(PUERTO, () => {
  console.log(`SecureBallot escuchando en http://localhost:${PUERTO}`);
  console.log(`Base de datos: ${ctx.bd.ruta}`);
  if (ctx.smsSimulado) console.log('Transporte SMS SIMULADO activo: los códigos se consultan en /telefono (SB_SMS_SIMULADO=no lo desactiva).');
  if (claveInicial) {
    console.log('\nPrimera ejecución: se creó el administrador de la plataforma.');
    console.log(`  usuario: admin   contraseña temporal: ${claveInicial}`);
    console.log('  Deberá cambiarla al iniciar sesión. Este mensaje no se vuelve a mostrar.\n');
  }
});

function cerrar() { servidor.close(() => { ctx.bd.close(); process.exit(0); }); }
process.on('SIGINT', cerrar);
process.on('SIGTERM', cerrar);
