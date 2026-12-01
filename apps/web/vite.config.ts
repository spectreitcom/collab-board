import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ command }) => ({
  server: {
    port: 3000,
    host: true,
    // Without Nginx (plain `pnpm dev`), forward API calls to the local backend.
    proxy: {
      '/api': { target: process.env.API_PROXY_TARGET ?? 'http://localhost:4000' },
    },
  },
  resolve: {
    tsconfigPaths: true,
  },
  // Production build only: bundle every dependency into the SSR output, so the runtime image needs just
  // `dist/` and srvx. The dev server must keep CommonJS dependencies (e.g. react) external.
  ...(command === 'build' ? { ssr: { noExternal: true } } : {}),
  plugins: [tailwindcss(), tanstackStart(), viteReact()],
}));
