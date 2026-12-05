import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Root-relative alias works both in Vite dev and in the production bundle.
// TypeScript resolves the same alias through tsconfig.json `paths`.
// Production keeps VITE_API_URL empty by default: the built SPA is served by
// the same Worker as /api/*, so the client uses relative URLs.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': '/src' },
  },
  server: {
    port: 5173,
    host: '0.0.0.0',
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2020',
  },
});
