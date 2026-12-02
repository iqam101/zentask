import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// `npm run dev` serves the UI with hot reload and forwards /api to `npm run dev:api` (wrangler on :8787).
export default defineConfig({
  plugins: [react()],
  // Shown in the sidebar ("Updated …") so you can tell which version is live.
  define: { __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:8787' } },
  build: { outDir: 'dist', chunkSizeWarningLimit: 1200, emptyOutDir: true },
});
