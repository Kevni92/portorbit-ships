import { defineConfig } from 'vite';

// Demo application. A relative base keeps the build deployable to any
// GitHub Pages sub path without further configuration.
export default defineConfig({
  root: 'demo',
  base: './',
  build: {
    outDir: '../dist-demo',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
  },
  server: { port: 5173 },
  preview: { port: 4173 },
});
