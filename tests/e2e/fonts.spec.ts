import { test, expect } from '@playwright/test';
import { watch } from './pageProblems.js';

/**
 * Fonts are self-hosted (`assets/fonts/`, `@font-face` in `styles/tokens.css`).
 *
 * For every page this asserts what the network panel would show:
 *   1. the page asks nothing of another origin while it loads;
 *   2. the UI font is fetched from our own server, once, as a woff2;
 *   3. the browser really renders with it (a wrong path or a broken file
 *      leaves the fallback font in place without any error).
 */

const PAGES = [
  '/',
  '/html/simulator.html',
  '/html/traffic.html',
  '/html/rush-hour.html',
  '/html/race.html',
  '/html/world.html',
  '/html/human-training.html',
  '/html/gallery.html?show=buttons',
];

const UI_FONT = '/assets/fonts/space-grotesk-latin.woff2';

for (const url of PAGES) {
  test(`${url} loads its fonts from this server only`, async ({ page }) => {
    const problems = watch(page);
    const requested: string[] = [];
    const fontResponses: { url: string; status: number; type: string }[] = [];
    page.on('request', (req) => requested.push(req.url()));
    page.on('response', (res) => {
      if (new URL(res.url()).pathname.startsWith('/assets/fonts/')) {
        fontResponses.push({
          url: new URL(res.url()).pathname,
          status: res.status(),
          type: res.headers()['content-type'] ?? '',
        });
      }
    });

    await page.goto(url, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);

    // 1. Nothing leaves the origin (data: and blob: URLs are not requests).
    const origin = new URL(page.url()).origin;
    const elsewhere = requested.filter(
      (u) => /^https?:/.test(u) && new URL(u).origin !== origin,
    );
    expect(elsewhere, 'requests to another origin').toEqual([]);

    // 2. The UI font came from here, once (a preload without `crossorigin`
    //    would fetch it twice), as a woff2.
    const ui = fontResponses.filter((f) => f.url === UI_FONT);
    expect(ui, 'responses for the UI font').toHaveLength(1);
    expect(ui[0].status).toBe(200);
    expect(ui[0].type).toContain('font/woff2');

    // 3. The face is loaded — a face only loads when some text on the page
    //    is drawn with it — and none failed.
    const faces = await page.evaluate(() =>
      [...document.fonts].map((f) => ({
        family: f.family.replace(/["']/g, ''),
        status: f.status,
      })),
    );
    expect(faces.filter((f) => f.status === 'error')).toEqual([]);
    expect(
      faces.some((f) => f.family === 'Space Grotesk' && f.status === 'loaded'),
      'a loaded Space Grotesk face',
    ).toBe(true);
    expect(problems.errors).toEqual([]);
    expect(problems.failedRequests).toEqual([]);
  });
}
