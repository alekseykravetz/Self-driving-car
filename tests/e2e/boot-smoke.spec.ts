import { test, expect, type Page } from '@playwright/test';

/**
 * Boot smoke test — the check a bundler would otherwise give us for free.
 *
 * Every page is a single `<script type="module">` whose imports the browser
 * resolves one request at a time. For each page this asserts:
 *   1. no uncaught exception and no console error;
 *   2. no same-origin request failed (a wrong `.js` path is a 404 here, and
 *      a 404 on a module stops the whole page);
 *   3. every custom element in the document is defined (a missing
 *      side-effect import leaves the tag as an inert unknown element);
 *   4. a canvas actually has pixels on it.
 */

interface PageCase {
  name: string;
  url: string;
  /** What a user does before the page first draws (dismiss a start dialog). */
  start?: (page: Page) => Promise<void>;
}

const click = (selector: string) => async (page: Page) => {
  await page.locator(selector).click();
};

const PAGES: PageCase[] = [
  {
    name: 'landing',
    url: '/',
    // The live preview only runs once its card scrolls into view.
    start: (page) =>
      page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)),
  },
  {
    name: 'training (world)',
    url: '/html/simulator.html',
    start: click('#tiStartBtn'),
  },
  {
    name: 'training (simple)',
    url: '/html/simulator.html?mode=simple',
    start: click('#tiStartBtn'),
  },
  { name: 'traffic', url: '/html/traffic.html' },
  { name: 'race', url: '/html/race.html' },
  { name: 'world editor', url: '/html/world.html' },
  {
    name: 'human training',
    url: '/html/human-training.html?mode=simple',
    start: click('#htcStartBtn'),
  },
];

interface Problems {
  errors: string[];
  failedRequests: string[];
}

function watch(page: Page): Problems {
  const problems: Problems = { errors: [], failedRequests: [] };
  const sameOrigin = (url: string): boolean =>
    url.startsWith('http://localhost:9090');

  page.on('pageerror', (err) =>
    problems.errors.push(`uncaught: ${err.message}`),
  );
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    // A blocked web-font CDN must not fail the suite; our own files must.
    const from = msg.location().url;
    if (from && !sameOrigin(from)) return;
    problems.errors.push(`console.error: ${msg.text()}`);
  });
  page.on('requestfailed', (req) => {
    if (sameOrigin(req.url())) {
      problems.failedRequests.push(
        `${req.url()} (${req.failure()?.errorText})`,
      );
    }
  });
  page.on('response', (res) => {
    if (sameOrigin(res.url()) && res.status() >= 400) {
      problems.failedRequests.push(`${res.url()} (HTTP ${res.status()})`);
    }
  });
  return problems;
}

for (const { name, url, start } of PAGES) {
  test(`${name} boots cleanly`, async ({ page }) => {
    const problems = watch(page);
    await page.goto(url, { waitUntil: 'load' });

    // The module graph has loaded and run once a canvas is in the document.
    await page.locator('canvas').first().waitFor({ state: 'attached' });

    // 3. No tag is waiting for a definition that never loaded.
    const undefinedTags = await page.evaluate(() =>
      [
        ...new Set(
          [...document.querySelectorAll(':not(:defined)')].map(
            (el) => el.localName,
          ),
        ),
      ].sort(),
    );
    expect(undefinedTags, 'custom elements with no definition').toEqual([]);

    // 4. Some canvas has been drawn on (more than one distinct pixel value).
    await start?.(page);
    await expect
      .poll(
        () =>
          page.evaluate(() =>
            [...document.querySelectorAll('canvas')].some((canvas) => {
              if (canvas.width === 0 || canvas.height === 0) return false;
              const ctx = canvas.getContext('2d');
              if (!ctx) return false;
              const { data } = ctx.getImageData(
                0,
                0,
                canvas.width,
                canvas.height,
              );
              const first = new Uint32Array(data.buffer);
              const reference = first[0];
              for (let i = 1; i < first.length; i += 97) {
                if (first[i] !== reference) return true;
              }
              return false;
            }),
          ),
        { message: 'no canvas has any drawing on it', timeout: 15000 },
      )
      .toBe(true);

    expect(problems.failedRequests, 'failed same-origin requests').toEqual([]);
    expect(problems.errors, 'errors while booting').toEqual([]);
  });
}
