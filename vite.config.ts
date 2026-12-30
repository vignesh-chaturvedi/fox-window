import { defineConfig } from 'vite';

export default defineConfig({
  // GitHub Pages serves the site from /fox-window/. Relative paths work there
  // and anywhere else.
  base: './',
  worker: { format: 'es' },
  // MediaPipe loads its own wasm by address, so it must stay as it is.
  optimizeDeps: { exclude: ['@mediapipe/tasks-vision'] },
  build: { target: 'es2023', chunkSizeWarningLimit: 900 },
});
