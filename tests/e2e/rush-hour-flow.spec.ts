import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { watch } from './pageProblems.js';

/** The Rush Hour page: a city drives out, from the first Start to a Reset. */

const count = async (page: Page, id: string): Promise<number> =>
  Number((await page.locator(`#${id}`).innerText()).replaceAll(',', ''));

/** Opens the page with a big imported city, ready to start. */
async function openCity(page: Page): Promise<void> {
  await page.addInitScript(() =>
    localStorage.setItem('store:activeWorld', 'store:Ashkelon_city.world'),
  );
  await page.goto('/html/rush-hour.html', { waitUntil: 'load' });
  await expect(page.locator('#rushPlan')).toContainText('9 city exits', {
    timeout: 60_000,
  });
}

test('two mornings are compared: one with a closed road', async ({ page }) => {
  test.setTimeout(120_000);
  const problems = watch(page);
  await openCity(page);
  const start = page.locator('#rushStartBtn');
  const run = async (): Promise<void> => {
    await page.locator('[data-tab="jams"]').click();
    await start.click();
    await expect(page.locator('.rush-place').first()).toBeVisible({
      timeout: 60_000,
    });
    await start.click();
  };
  await page.locator('[data-speed="60"]').click();
  await run();
  const change = page.locator('[data-overlay="change"]');
  await expect(change).toBeDisabled();
  await page.locator('#rushKeepBtn').click();
  // The first place on the list comes to the middle of the map.
  await page.locator('.rush-place').first().click();
  await page.locator('#rushResetBtn').click();

  // Close the road at that place, and open it again.
  await page.locator('[data-tab="morning"]').click();
  const closed: Locator = page.locator('#rushClosed li');
  const pressMiddle = async (): Promise<void> => {
    const { width, height } = await page.evaluate(() => {
      const { clientWidth, clientHeight } =
        document.querySelector<HTMLElement>('#gameCanvas')!;
      return { width: clientWidth, height: clientHeight };
    });
    await page.locator('#gameCanvas').click({
      position: { x: width / 2, y: height / 2 },
    });
  };
  await pressMiddle();
  await expect(closed).toHaveCount(0);
  await page.locator('#rushPickRoad').click();
  await pressMiddle();
  await expect(closed).toHaveCount(1);
  await pressMiddle();
  await expect(closed).toHaveCount(0);
  await pressMiddle();
  await expect(closed).toHaveCount(1);
  await page.locator('#rushPickRoad').click();

  await run();
  await expect(page.locator('#rushCompare')).toBeVisible();
  await expect(page.locator('#rushThisSettings')).toContainText(
    '1 closed road',
  );
  await change.click();
  await expect(change).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#rushForgetBtn').click();
  await expect(page.locator('#rushCompare')).toBeHidden();
  await expect(change).toHaveAttribute('aria-pressed', 'false');

  expect(problems.errors).toEqual([]);
  expect(problems.failedRequests).toEqual([]);
});

test('the cars are shared out between the exits', async ({ page }) => {
  await openCity(page);
  const rows = page.locator('.rush-exit');
  await expect(rows).toHaveCount(9);
  await page.locator('[data-exits="shares"]').click();
  const shares = page.locator('.rush-exit-share');
  for (let i = 0; i < 9; i++) {
    await shares.nth(i).fill(i < 2 ? '50' : '0');
    await shares.nth(i).press('Tab');
  }
  await expect(rows.nth(2)).toContainText(/(^|\D)0 cars/);
  await expect(rows.nth(0)).toContainText(/4,[5-8]\d\d cars/);
  await expect(page.locator('#rushStartBtn')).toBeEnabled();
});

test('a city drives out, stops and starts again', async ({ page }) => {
  test.setTimeout(120_000);
  const problems = watch(page);
  await page.goto('/html/rush-hour.html', { waitUntil: 'load' });

  // The world shown first has no city exits: the page says so.
  const start = page.locator('#rushStartBtn');
  await expect(page.locator('#rushPlan')).toContainText('No way out');
  await expect(start).toBeDisabled();

  await page.locator('#loadWorldBtn').click();
  await page
    .locator('#worldPickerList input[value="store:Ashkelon_city.world"]')
    .check();
  await expect(page.locator('#rushPlan')).toContainText('9 city exits', {
    timeout: 60_000,
  });
  await expect(page.locator('#rushClock')).toHaveText('08:00:00');

  // Fewer cars when a car stands for more square metres of house.
  const cars = async (): Promise<number> =>
    parseInt(
      (await page.locator('#rushPlan').innerText()).replaceAll(',', ''),
      10,
    );
  const before = await cars();
  await page.locator('#rushAreaPerCar').fill('760');
  await page.locator('#rushAreaPerCar').press('Tab');
  await expect.poll(cars).toBeLessThan(before * 0.8);

  await page.locator('[data-speed="60"]').click();
  await start.click();
  await expect(page.locator('#rushStartLabel')).toHaveText('Pause');
  await expect(page.locator('#rushSettings')).toHaveJSProperty(
    'disabled',
    true,
  );
  await expect
    .poll(() => count(page, 'rushDriving'), { timeout: 60_000 })
    .toBeGreaterThan(20);

  // The jams: a place in the list takes the map there.
  await page.locator('[data-tab="jams"]').click();
  await page.locator('[data-overlay="speed"]').click();
  await expect(page.locator('[data-overlay="speed"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const worst = page.locator('.rush-place').first();
  await expect(worst).toBeVisible({ timeout: 60_000 });
  await start.click();
  await expect(page.locator('#rushStartLabel')).toHaveText('Continue');
  const view = (): Promise<{ x: number; y: number; zoom: number }> =>
    page.evaluate(() => {
      const { __sim } = window as unknown as {
        __sim: {
          viewport: { offset: { x: number; y: number }; zoom: number };
        };
      };
      const { offset, zoom } = __sim.viewport;
      return { x: offset.x, y: offset.y, zoom };
    });
  const seenBefore = await view();
  await worst.click();
  await expect(worst).toHaveAttribute('aria-pressed', 'true');
  const seen = await view();
  expect(seen.zoom).toBeLessThan(seenBefore.zoom);
  expect([seen.x, seen.y]).not.toEqual([seenBefore.x, seenBefore.y]);
  await expect(page.locator('.time-chart-readout')).toContainText('Most:');
  const clock = await page.locator('#rushClock').innerText();
  await page.waitForTimeout(500);
  await expect(page.locator('#rushClock')).toHaveText(clock);

  await page.locator('#rushResetBtn').click();
  await expect(page.locator('#rushClock')).toHaveText('08:00:00');
  await expect(page.locator('#rushDriving')).toHaveText('0');
  await expect(start).toBeEnabled();

  expect(problems.errors).toEqual([]);
  expect(problems.failedRequests).toEqual([]);
});
