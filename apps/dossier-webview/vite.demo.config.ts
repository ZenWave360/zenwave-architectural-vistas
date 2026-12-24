import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// One classic script and one stylesheet, which scripts/build-demo.mjs puts inside demo.html: a page opened from the disk loads no module.
export default defineConfig({
  plugins: [react()],
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: 'dist-demo',
    lib: { entry: 'src/demo/main.tsx', formats: ['es'], fileName: 'demo', cssFileName: 'demo' },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
