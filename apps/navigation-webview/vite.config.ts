import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { navigationWebview } from '@zenwave360/vistas-navigation-page/vite';

export default defineConfig({
  base: './',
  plugins: [react(), navigationWebview()],
  server: {
    port: 3003,
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    // The host bridge must be in the entry chunk that index.html references, as in the other pages.
    modulePreload: { polyfill: false },
  },
});
