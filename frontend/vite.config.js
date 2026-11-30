import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Everything under /api goes to this app's own backend (it has its own
// accounts — no shared Quarc login). Mirrors nginx in production.
const apiProxy = {
  '/api': {
    target: process.env.VITE_API_PROXY_TARGET || 'http://localhost:3911',
    changeOrigin: true,
  },
};

export default defineConfig({
  plugins: [react()],
  server: { proxy: apiProxy },
  preview: { proxy: apiProxy },
  test: { environment: 'node' },
});
