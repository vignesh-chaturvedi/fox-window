import { test as base, expect, type Page } from '@playwright/test';

/** Fails any test in which the page throws, draws badly or calls another site. */
const test = base.extend<{ page: Page }>({
  page: async ({ page, baseURL }, use) => {
    const problems: string[] = [];
    page.on('pageerror', ({ message }) => problems.push(message));
    page.on('console', (message) => {
      if (/GL_INVALID|INVALID_OPERATION|Content Security Policy|shader/i.test(message.text())) problems.push(message.text());
    });
    page.on('request', (request) => {
      if (!request.url().startsWith(baseURL!) && !/^(blob|data):/.test(request.url())) problems.push(`Call to ${request.url()}`);
    });
    await use(page);
    expect(problems).toEqual([]);
  },
});

const phase = (page: Page, name: string) => expect(page.locator('html')).toHaveAttribute('data-phase', name);
const effect = (page: Page, name: string) => page.getByRole('group', { name: 'What the window shows' }).getByRole('button', { name });
const picked = (page: Page, name: string) => expect(effect(page, name)).toHaveAttribute('aria-pressed', 'true');

test('the performer opens the window, and brings a new effect each time', async ({ page }) => {
  await page.goto('/?effect=past');
  await phase(page, 'open');
  await picked(page, 'The past');
  await picked(page, 'Code rain');
  // The page itself stays where it is, whichever button gets into view.
  await effect(page, 'X-ray').focus();
  await page.waitForTimeout(400);
  expect(await page.locator('main').evaluate((main) => [main.scrollLeft, main.scrollTop])).toEqual([0, 0]);
});

test('a row of effects that is too long scrolls to the current one', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?effect=rain');
  await expect(effect(page, 'Code rain')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('1');
  await expect(effect(page, 'X-ray')).toBeInViewport({ ratio: 1 });
});

test('real hands in front of the camera open the window', async ({ page }) => {
  await page.goto('/?effect=past');
  await page.getByRole('button', { name: 'Use my camera' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'live');
  await phase(page, 'open');
  await expect(page.getByRole('heading', { name: 'Fox Window' })).toBeHidden();
  // Going back to the demo turns the camera off.
  await page.mouse.move(100, 100);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Turn the camera off' }).click();
  await expect(page.getByRole('heading', { name: 'Fox Window' })).toBeVisible();
});

test('a photo comes out in full size', async ({ page }) => {
  await page.goto('/?effect=past');
  await phase(page, 'open');
  await page.getByRole('button', { name: 'Photo' }).click();
  const dialog = page.getByRole('dialog', { name: 'Your photo' });
  await expect(dialog).toBeVisible();
  expect(await dialog.getByRole('img').evaluate((image: HTMLImageElement) => image.decode().then(() => image.naturalWidth))).toBeGreaterThanOrEqual(1066);
  await expect(dialog.getByRole('link', { name: 'Save' })).toHaveAttribute('download', /^fox-window-[\d-]+\.jpg$/);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('a photo can be taken while the demo is paused', async ({ page }) => {
  await page.goto('/?effect=past');
  await phase(page, 'open');
  await page.getByRole('button', { name: 'Pause the demo' }).click();
  await page.getByRole('button', { name: 'Photo' }).click();
  await expect(page.getByRole('dialog', { name: 'Your photo' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Play the demo' })).toBeVisible();
});

test('a clip can be recorded and saved', async ({ page }) => {
  await page.goto('/?effect=past');
  await page.keyboard.press('r');
  const stop = page.getByRole('button', { name: 'Stop recording' });
  await expect(stop).toBeVisible();
  await page.waitForTimeout(2000);
  await stop.click();
  const dialog = page.getByRole('dialog', { name: 'Your clip' });
  await expect(dialog).toBeVisible();
  await expect.poll(() => dialog.locator('video').evaluate((video: HTMLVideoElement) => video.videoWidth)).toBeGreaterThan(0);
  const download = page.waitForEvent('download');
  await dialog.getByRole('link', { name: 'Save' }).click();
  expect((await download).suggestedFilename()).toMatch(/^fox-window-[\d-]+\.(mp4|webm)$/);
});

const putUp = async (page: Page, song: string) => {
  await page.getByRole('button', { name: 'Strings' }).click();
  await page.getByRole('combobox', { name: 'Strings' }).selectOption(song);
  await expect(page.getByRole('region', { name: song })).toBeVisible();
};

test('strings go up for a song, wait for the right one, and come down again', async ({ page }) => {
  await page.goto('/?effect=past');
  await putUp(page, 'Ode to Joy');
  const lesson = page.getByRole('region', { name: 'Ode to Joy' });
  await expect(lesson).toContainText('0 of 30');
  // The first note is the top string on the left. A mouse plucks it too.
  await page.mouse.move(330, 120);
  await page.mouse.move(330, 420, { steps: 12 });
  await expect(lesson).toContainText('1 of 30');
  await page.getByRole('button', { name: 'Take them down' }).click();
  await expect(lesson).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Fox Window' })).toBeVisible();
});

test('strings can be drawn, stretched and taken down with a mouse', async ({ page }) => {
  await page.goto('/?effect=past');
  await page.getByRole('button', { name: 'Use my camera' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'live');
  await page.mouse.move(100, 100);
  await page.getByRole('button', { name: 'Strings' }).click();
  const bar = page.locator('#concert');
  await expect(bar).toContainText('Pinch in the air and pull');
  // Nothing sticks out of the panel, and the menus stand in one column.
  const panel = page.locator('#strings');
  expect(await panel.evaluate((box) => box.scrollWidth - box.clientWidth)).toBe(0);
  const lefts = await panel.getByRole('combobox').evaluateAll((menus) => menus.map((menu) => menu.getBoundingClientRect().left));
  expect(new Set(lefts).size).toBe(1);

  const drag = async (from: number, to: number) => {
    await page.mouse.move(from, 560);
    await page.mouse.down();
    await page.mouse.move(to, 560, { steps: 8 });
    await page.mouse.up();
  };
  await drag(200, 420);
  await expect(bar).toContainText('One string');
  // From its end on, it gets longer instead of there being two.
  await drag(422, 600);
  await expect(bar).toContainText('One string');
  await page.mouse.move(640, 300);
  await page.getByRole('button', { name: 'Take them down' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(bar).toBeHidden();
});

test('the page plays a song, and a clip has the sound in it', async ({ page }) => {
  await page.goto('/?effect=past');
  await putUp(page, 'Ode to Joy');
  await page.keyboard.press('r');
  const stop = page.getByRole('button', { name: 'Stop recording' });
  await expect(stop).toBeVisible();
  await page.keyboard.press('m');
  await page.waitForTimeout(3000);
  await stop.click();
  const video = page.getByRole('dialog', { name: 'Your clip' }).locator('video');
  await expect(video).toBeVisible();
  const loudest = await video.evaluate(async ({ src }: HTMLVideoElement) => {
    const sound = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await (await fetch(src)).arrayBuffer());
    return sound.getChannelData(0).reduce((most, v) => Math.max(most, Math.abs(v)), 0);
  });
  expect(loudest).toBeGreaterThan(0.05);
});

test('the handbook shows how to play', async ({ page }) => {
  await page.goto('/?effect=past');
  await page.getByRole('button', { name: 'Strings' }).click();
  await page.getByRole('button', { name: 'How to play' }).click();
  const handbook = page.getByRole('dialog', { name: 'Playing the strings' });
  await expect(handbook).toBeVisible();
  for (const picture of await handbook.getByRole('img').all()) {
    await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  }
  await expect(handbook).toContainText('C4');
  await handbook.getByText('Für Elise').click();
  await handbook.getByRole('button', { name: 'Put up the strings' }).click();
  await expect(handbook).toBeHidden();
  await expect(page.getByRole('region', { name: 'Für Elise' })).toBeVisible();
});

test('a blocked camera is explained, and can be tried again', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('No', 'NotAllowedError'));
  });
  await page.goto('/?effect=past');
  await page.getByRole('button', { name: 'Use my camera' }).click();
  await expect(page.getByRole('alert')).toContainText('The camera is blocked');
  await expect(page.getByRole('button', { name: 'Use my camera' })).toBeEnabled();
});

test('the keyboard reaches everything', async ({ page }) => {
  await page.goto('/?effect=rain');
  await page.keyboard.press('0');
  await picked(page, 'The past');
  await page.keyboard.press(' ');
  await picked(page, 'Code rain');
  for (const button of await page.getByRole('button').all()) await expect(button).toHaveAccessibleName(/\w/);
  await page.getByRole('button', { name: 'Settings' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeHidden();
});

/** How bright the middle of the drawing is, from 0 to 255. */
const brightness = async (page: Page) => {
  const shot = (await page.locator('#stage').screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0))]));
    const ctx = new OffscreenCanvas(1, 1).getContext('2d')!;
    const { width: w, height: h } = picture;
    ctx.drawImage(picture, w * 0.45, h * 0.35, w * 0.1, h * 0.15, 0, 0, 1, 1);
    return ctx.getImageData(0, 0, 1, 1).data[1]!;
  }, shot);
};

test('an effect that is picked while the demo is paused has something to show', async ({ page }) => {
  await page.goto('/?effect=rain');
  await phase(page, 'open');
  await page.getByRole('button', { name: 'Pause the demo' }).click();
  await effect(page, 'The past').click();
  await expect.poll(() => brightness(page)).toBeGreaterThan(60);
});

test('every effect draws its own picture', async ({ page }) => {
  test.skip(Boolean(process.env.CI), 'Needs a graphics chip');
  await page.goto('/');
  await phase(page, 'open');
  await page.getByRole('button', { name: 'Pause the demo' }).click();
  const seen = new Set<string>();
  const buttons = await page.getByRole('group', { name: 'What the window shows' }).getByRole('button').all();
  for (const button of buttons) {
    await button.click();
    await page.waitForTimeout(400);
    seen.add((await page.locator('#stage').screenshot()).toString('base64'));
  }
  expect(seen.size).toBe(buttons.length);
});
