import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import config from '../../playwright.config';

const large = fileURLToPath(new URL('../fixtures/hands-large.mjpeg', import.meta.url));
const { args = [] } = config.use!.launchOptions!;

test.use({
  launchOptions: { args: args.map((arg) => (arg.startsWith('--use-file-for-fake-video-capture') ? `--use-file-for-fake-video-capture=${large}` : arg)) },
});

// Browsers scale such pictures on their way to the screen, but not on their way
// to the trackers. Everything was then drawn in the wrong place.
test('a camera with more pixels than asked for works just as well', async ({ page }) => {
  await page.goto('/?effect=indigo');
  await page.getByRole('button', { name: 'Use my camera' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'live');
  await expect(page.locator('html')).toHaveAttribute('data-phase', 'open');
});
