import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { dossierWebview } from '@zenwave360/vistas-dossier-page/vite';

export default defineConfig({
  base: './',
  plugins: [react(), dossierWebview()],
  server: {
    port: 3002,
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    // The host bridge must be in the entry chunk that index.html references, as in the other pages.
    modulePreload: { polyfill: false },
  },
});
