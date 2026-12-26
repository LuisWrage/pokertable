/// <reference types="vitest/config" />
import { defaultClientConditions, defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** The server with tables, matchmaking and login (npm run dev). It must see the address of the page, not its own. */
const worker = { target: 'http://localhost:8787', changeOrigin: false };

/** The public site: its tables, and the address of every link that leaves the app. */
const SITE = 'https://pokertable.pokertable.workers.dev';

/** `--mode ios`: the pages that lie inside the app. `APP_SERVER` points a test build at another server. */
function appServer(): string {
  const { origin, protocol, hostname } = new URL(process.env.APP_SERVER || SITE);
  if (protocol !== 'https:' && hostname !== 'localhost') throw new Error(`APP_SERVER needs https: ${origin}`);
  return origin;
}

/** The app has no server that could send public/_headers, so the page brings its own rules. */
const appPolicy = (server: string): Plugin => ({
  name: 'app-policy',
  transformIndexHtml: () => [{
    tag: 'meta',
    injectTo: 'head-prepend',
    attrs: {
      'http-equiv': 'Content-Security-Policy',
      content: `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ${server} ${server.replace(/^http/, 'ws')}; object-src 'none'; base-uri 'none'; form-action 'none'`,
    },
  }],
});

export default defineConfig(({ mode }) => {
  const server = mode === 'ios' ? appServer() : null;
  return {
    plugins: [react(), ...(server ? [appPolicy(server)] : [])],
    // The app takes its side of src/platform/ (`imports` in package.json).
    ...(server ? { resolve: { conditions: ['ios', ...defaultClientConditions] } } : {}),
    define: { __APP_SERVER__: JSON.stringify(server) },
    server: { port: 5173, proxy: { '/api': { ...worker, ws: true }, '/parties': { ...worker, ws: true } } },
    build: { target: 'es2022', sourcemap: false, ...(server ? { outDir: 'dist-ios' } : {}) },
    test: {
      include: ['tests/**/*.test.ts'],
      environment: 'node',
    },
  };
});
