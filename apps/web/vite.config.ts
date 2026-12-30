import react from '@vitejs/plugin-react';
import type { ProxyOptions } from 'vite';
import { defineConfig } from 'vitest/config';

// In development the browser talks only to the Vite server; /api and the live socket are
// proxied to the backend. Everything is then same-origin, so the session cookie
// (SameSite=Strict) and the server's Origin check work without exceptions.
const backend = process.env.API_URL ?? 'http://127.0.0.1:3000';

// The proxy must keep the Host the browser used. Vite 8 replaces it with the backend's
// address, and the backend would then see the page's Origin as a foreign site and refuse login.
const keepHost: ProxyOptions['configure'] = (proxy) => {
  proxy.on('proxyReq', (proxyReq, req) => {
    if (req.headers.host !== undefined) proxyReq.setHeader('host', req.headers.host);
  });
  proxy.on('proxyReqWs', (proxyReq, req) => {
    if (req.headers.host !== undefined) proxyReq.setHeader('host', req.headers.host);
  });
};

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: backend, configure: keepHost },
      '/socket.io': { target: backend, ws: true, configure: keepHost },
    },
  },
  test: {
    name: 'web',
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
