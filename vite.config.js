import { defineConfig } from 'vite';

export default defineConfig({
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  worker: { format: 'es' },
  // Online play in development: run `npm run server` next to `npm run dev`.
  server: { proxy: { '/ws': { target: 'ws://localhost:8787', ws: true } } },
});
