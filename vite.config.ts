import { defineConfig } from 'vitest/config';

/**
 * The page may only talk to its own site, so nothing the camera sees can leave.
 * Workers have rules of their own: see src/tracking/same-origin.ts.
 */
const POLICY = [
  "default-src 'self'",
  "connect-src 'self' blob:",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

export default defineConfig({
  // GitHub Pages serves the site from /fox-window/. Relative paths work there
  // and anywhere else.
  base: './',
  worker: { format: 'es' },
  // MediaPipe loads its own wasm by address, so it must stay as it is.
  optimizeDeps: { exclude: ['@mediapipe/tasks-vision'] },
  build: { target: 'es2023', chunkSizeWarningLimit: 900 },
  plugins: [
    {
      name: 'content-security-policy',
      // Vite's own tools for development would not survive it.
      apply: 'build',
      transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY }, injectTo: 'head-prepend' }],
    },
  ],
  test: { include: ['tests/*.test.ts'] },
});
