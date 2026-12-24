/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/** The server with tables, matchmaking and login (npm run dev). It must see the address of the page, not its own. */
const worker = { target: 'http://localhost:8787', changeOrigin: false };

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': { ...worker, ws: true }, '/parties': { ...worker, ws: true } } },
  build: { target: 'es2022', sourcemap: false },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
