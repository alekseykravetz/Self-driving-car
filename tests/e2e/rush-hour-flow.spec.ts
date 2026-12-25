import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { watch } from './pageProblems.js';

/** The Rush Hour page: a city drives out, from the first Start to a Reset. */

const count = async (page: Page, id: string): Promise<number> =>
  Number((await page.locator(`#${id}`).innerText()).replaceAll(',', ''));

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
