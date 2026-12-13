/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// /api проксируется на backend: браузер видит один origin, CORS на сервере не нужен.
// Адрес backend — переменная BACKEND (по умолчанию http://localhost:8080).
const backend = process.env.BACKEND ?? 'http://localhost:8080';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': { target: backend, changeOrigin: false } },
  },
  preview: {
    port: 4173,
    proxy: { '/api': { target: backend, changeOrigin: false } },
  },
  test: {
    environment: 'jsdom',
    globals: true,   // нужно Testing Library для автоматической очистки DOM между тестами
    setupFiles: ['./src/test-setup.ts'],
    css: false,
  },
});
