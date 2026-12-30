import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const PORT = 4173;
const hands = fileURLToPath(new URL('./tests/fixtures/hands.mjpeg', import.meta.url));
const graphics = process.platform === 'darwin' ? ['--use-angle=metal'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

/** Tests of the finished site, in a real browser with a pretend camera. */
export default defineConfig({
  testDir: 'tests/browser',
  // Tracking and drawing keep a whole computer busy, so one test at a time.
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 30_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  webServer: {
    command: `npm run preview -- --port ${PORT} --strictPort`,
    port: PORT,
    reuseExistingServer: !process.env.CI,
  },
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1280, height: 720 },
    // The browser that is already here, except on the build machine.
    channel: process.env.CI ? undefined : 'chrome',
    launchOptions: {
      args: [...graphics, '--ignore-gpu-blocklist', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${hands}`],
    },
  },
});
