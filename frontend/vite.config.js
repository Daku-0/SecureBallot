import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // En desarrollo, las llamadas a /api se reenvian al backend (npm start, en la raiz).
    // changeOrigin: false conserva el Host de la pagina (localhost:5173): el backend compara
    // Origin con Host y asi acepta las peticiones que modifican sin SB_ORIGENES_PERMITIDOS.
    // (La forma abreviada '/api': 'http://...' de Vite activa changeOrigin: true.)
    proxy: { '/api': { target: 'http://localhost:3001', changeOrigin: false } },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.js'],
    // Extension .vtest.jsx a proposito: el Jest de la raiz del repo NO las recoge
    include: ['tests/**/*.vtest.{js,jsx}'],
  },
});
