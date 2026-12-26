import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { expect, test, type Page } from '@playwright/test';

/** Collects console errors and uncaught exceptions; GPU driver chatter is ignored. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    // MediaPipe's blocked metrics upload (see "nothing leaves the device") is expected.
    if (
      m.type() === 'error' &&
      !/GL Driver|WebGL|TensorFlow|Content Security Policy|odml|Logging failed/.test(m.text())
    ) {
      errors.push(m.text());
    }
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

const notes = async (page: Page) => Number(await page.getAttribute('#app', 'data-notes'));

test('the start screen loads cleanly with ghost hands playing behind it', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Thin Air' })).toBeVisible();
  await expect(page.locator('#app')).toHaveAttribute('data-hands', '2');
  // The silent attract loop shows notes but does not count them as played.
  await page.waitForTimeout(2500);
  expect(await notes(page)).toBe(0);
  expect(errors).toEqual([]);
});

test('the demo plays notes through the gesture pipeline', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Watch the ghost hands play' }).click();
  await expect(page.locator('#demoBar')).toBeVisible();
  await expect(page.locator('#demoTitle')).toHaveText('Ode to Joy');
  await expect.poll(() => notes(page), { timeout: 10_000 }).toBeGreaterThan(4);
  await page.getByRole('button', { name: 'Next piece' }).click();
  await expect(page.locator('#demoTitle')).toHaveText('Minuet in G');
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.locator('#app')).toHaveAttribute('data-mode', 'free');
  expect(errors).toEqual([]);
});

test('the computer keyboard and touch play notes', async ({ page }) => {
  await page.goto('/?keys');
  await expect(page.locator('#app')).toHaveAttribute('data-mode', 'free');
  await page.keyboard.down('KeyA');
  await page.keyboard.up('KeyA');
  await expect.poll(() => notes(page)).toBe(1);
  // Tap the middle of the keyboard strip at the bottom of the stage.
  const box = (await page.locator('#stage').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 40);
  await expect.poll(() => notes(page)).toBe(2);
  // Octave up changes the label.
  const before = await page.textContent('#octLabel');
  await page.keyboard.press('KeyX');
  await expect(page.locator('#octLabel')).not.toHaveText(before!);
});

test('a recorded take downloads as a valid MIDI file and a WAV', async ({ page }) => {
  await page.goto('/?keys');
  await page.getByRole('button', { name: /Record/ }).click();
  for (const key of ['KeyA', 'KeyD', 'KeyG']) {
    await page.keyboard.down(key);
    await page.waitForTimeout(150);
    await page.keyboard.up(key);
  }
  await page.getByRole('button', { name: /Stop ·/ }).click();
  await expect(page.locator('#takeTools')).toBeVisible();

  const [midi] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'MIDI' }).click()]);
  expect(midi.suggestedFilename()).toMatch(/^thin-air-.*\.mid$/);
  const bytes = await readFile(await midi.path());
  expect(bytes.subarray(0, 4).toString('latin1')).toBe('MThd');
  // Three note-ons (0x90) in the track.
  expect([...bytes].filter((b) => b === 0x90)).toHaveLength(3);

  const [wav] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'WAV' }).click()]);
  const audio = await readFile(await wav.path());
  expect(audio.subarray(0, 4).toString('latin1')).toBe('RIFF');
  expect(audio.length).toBeGreaterThan(44 + 44100 * 4 * 3); // at least 3 s of 16-bit stereo
});

test('settings are remembered', async ({ page }) => {
  await page.goto('/?keys');
  await page.selectOption('#instrument', 'glass');
  await page.selectOption('#layout', 'pentatonic');
  await expect(page.locator('#rootField')).toBeVisible();
  await page.reload();
  await expect(page.locator('#instrument')).toHaveValue('glass');
  await expect(page.locator('#layout')).toHaveValue('pentatonic');
});

test('the camera and hand-tracking model start, and nothing leaves the device', async ({ page }) => {
  const errors = watchErrors(page);
  const outside: string[] = [];
  page.on('request', (r) => {
    if (!/^(http:\/\/localhost:4173|data:|blob:)/.test(r.url())) outside.push(`${r.method()} ${r.url()}`);
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play with my hands' }).click();
  await expect(page.locator('#app')).toHaveAttribute('data-camera', 'on', { timeout: 60_000 });
  await expect(page.locator('#app')).toHaveAttribute('data-mode', 'camera');
  await expect(page.getByRole('button', { name: 'Stop camera' })).toBeVisible();
  // Stopping closes MediaPipe, which tries to flush its usage metrics to Google; the CSP refuses it.
  await page.getByRole('button', { name: 'Stop camera' }).click();
  await expect(page.locator('#app')).toHaveAttribute('data-camera', 'off');
  await page.waitForTimeout(500);
  expect(outside).toEqual([]);
  expect(errors).toEqual([]);
});

test('a page that blocks the camera gets a clear message and the demo still works', async ({ page }) => {
  // Another site (a second local server, so another origin) embeds the app
  // in an iframe without allow="camera".
  const server = createServer((_, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end('<iframe src="http://localhost:4173/" style="width:1200px;height:760px;border:0"></iframe>');
  });
  await new Promise<void>((resolve) => server.listen(4174, 'localhost', resolve));
  try {
    await page.goto('http://localhost:4174/');
    const frame = page.frameLocator('iframe');
    await frame.getByRole('button', { name: 'Play with my hands' }).click();
    await expect(frame.locator('#app')).toHaveAttribute('data-camera', 'error:blocked-by-page');
    await expect(frame.getByRole('alert')).toContainText('The camera is blocked here');
    await frame.getByRole('button', { name: 'Watch the ghost hands play' }).click();
    await expect(frame.locator('#app')).toHaveAttribute('data-mode', 'demo');
  } finally {
    await new Promise<void>((resolve) =>
      server.close(() => {
        resolve();
      }),
    );
  }
});

test('real hands on camera play real notes', async ({ page }) => {
  test.skip(!process.env.HAND_VIDEO, 'Set HAND_VIDEO to a .y4m of hands (scripts/make-hand-video.sh)');
  await page.goto('/');
  await page.getByRole('button', { name: 'Play with my hands' }).click();
  await expect(page.locator('#app')).toHaveAttribute('data-camera', 'on', { timeout: 60_000 });
  await expect(page.locator('#app')).toHaveAttribute('data-hands', '1', { timeout: 30_000 });
  await expect.poll(() => notes(page), { timeout: 30_000 }).toBeGreaterThan(2);
  await expect(page.locator('#app')).toHaveAttribute('data-last-note', / (index|middle|ring|pinky)$/);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 393, height: 851 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

  test('lays out and plays by touch', async ({ page }) => {
    await page.goto('/?keys');
    await expect(page.locator('.bar')).toBeVisible();
    const box = (await page.locator('#stage').boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height - 40);
    await expect.poll(() => notes(page)).toBe(1);
  });
});
