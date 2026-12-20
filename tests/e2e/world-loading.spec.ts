import { test, expect, type Locator, type Page } from '@playwright/test';
import { watch } from './pageProblems.js';

/**
 * A city-sized world takes seconds to rebuild its road geometry. The
 * simulator pages build it in time slices behind `<generation-progress>`, so
 * the page keeps drawing frames instead of freezing.
 */

const CITY = 'Ashkelon_city.world';

/**
 * Record, from the first script on, how often the overlay is shown and how many
 * animation frames the page painted while it was up.
 */
async function instrument(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const probe = { overlayShown: 0, framesBehindOverlay: 0 };
    (window as unknown as { __probe: typeof probe }).__probe = probe;
    const tick = (): void => {
      const overlay = document.querySelector('generation-progress');
      if (
        overlay &&
        overlay.childElementCount > 0 &&
        !overlay.hasAttribute('hidden')
      ) {
        probe.framesBehindOverlay++;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    new MutationObserver(() => {
      const overlay = document.querySelector('generation-progress');
      // Before it renders the element has neither children nor `hidden`.
      if (
        overlay &&
        overlay.childElementCount > 0 &&
        !overlay.hasAttribute('hidden')
      ) {
        probe.overlayShown++;
      }
    }).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['hidden'],
    });
  });
}

const probe = (
  page: Page,
): Promise<{
  overlayShown: number;
  framesBehindOverlay: number;
}> =>
  page.evaluate(
    () =>
      (
        window as unknown as {
          __probe: {
            overlayShown: number;
            framesBehindOverlay: number;
          };
        }
      ).__probe,
  );

/**
 * The overlay element. Its host has no box, so Playwright's `toBeHidden()` is
 * true even while it is showing: the tests read the `hidden` attribute the
 * element sets (`start()` removes it, `finish()` puts it back).
 */
const overlay = (page: Page): Locator => page.locator('generation-progress');

test('a small world opens without the loading overlay', async ({ page }) => {
  await instrument(page);
  const problems = watch(page);
  await page.goto('/html/traffic.html', { waitUntil: 'load' });
  await page.waitForLoadState('networkidle');

  await expect(overlay(page)).toHaveAttribute('hidden', '');
  expect((await probe(page)).overlayShown).toBe(0);
  expect(problems.errors).toEqual([]);
});

test('picking the city world builds it behind the overlay, in slices', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await instrument(page);
  const problems = watch(page);
  await page.goto('/html/traffic.html', { waitUntil: 'load' });
  await page.waitForLoadState('networkidle');

  await page.locator('#loadWorldBtn').click();
  await page.locator(`#worldPickerList input[value="store:${CITY}"]`).check();
  await expect(page.locator('#selectedWorldName')).toHaveText('Ashkelon_city', {
    timeout: 60_000,
  });

  // The overlay comes up while the roads are rebuilt, then goes away.
  await expect
    .poll(async () => (await probe(page)).overlayShown, { timeout: 60_000 })
    .toBeGreaterThan(0);
  await expect(overlay(page)).toHaveAttribute('hidden', '', {
    timeout: 60_000,
  });

  // A blocking build paints no frame while the overlay is up; the sliced
  // one keeps the page drawing (a frame after every slice).
  const result = await probe(page);
  expect(result.framesBehindOverlay).toBeGreaterThan(5);
  expect(problems.failedRequests).toEqual([]);
  expect(problems.errors).toEqual([]);
});

test('a page that starts on the city world shows the overlay and boots', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await instrument(page);
  const problems = watch(page);
  await page.addInitScript((file) => {
    localStorage.setItem('store:activeWorld', `store:${file}`);
  }, CITY);
  await page.goto('/html/traffic.html', { waitUntil: 'load' });

  await expect(page.locator('#selectedWorldName')).toHaveText('Ashkelon_city', {
    timeout: 60_000,
  });
  await expect(overlay(page)).toHaveAttribute('hidden', '', {
    timeout: 60_000,
  });
  const result = await probe(page);
  expect(result.overlayShown).toBeGreaterThan(0);
  expect(result.framesBehindOverlay).toBeGreaterThan(5);
  expect(problems.failedRequests).toEqual([]);
  expect(problems.errors).toEqual([]);
});
