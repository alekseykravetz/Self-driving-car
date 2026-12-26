import { test, expect, type Page } from '@playwright/test';

/**
 * Bundled worlds are LISTED from `store/manifest.json` and a world file is
 * downloaded only when that world is used. Before this, every page fetched
 * and parsed every `.world` file (about 11 MB) to show six names.
 *
 * Each test starts with empty storage, so the selected world is the first
 * one in the manifest: `circle.world`.
 */

const CITY = 'Ashkelon_city.world';

interface Manifest {
  worlds: unknown[];
}

/** The `.world` files the page asks for, in request order. */
function watchWorldRequests(page: Page): string[] {
  const files: string[] = [];
  page.on('request', (request) => {
    const match = /\/store\/world\/([^/?#]+)/.exec(request.url());
    if (match) files.push(decodeURIComponent(match[1]));
  });
  return files;
}

test('the landing page lists all worlds but downloads only the preview world', async ({
  page,
}) => {
  const worlds = watchWorldRequests(page);
  const manifest = page.waitForResponse((r) =>
    r.url().endsWith('/store/manifest.json'),
  );
  await page.goto('/', { waitUntil: 'load' });
  expect((await manifest).ok()).toBe(true);
  const { worlds: listed } = (await (await manifest).json()) as Manifest;
  expect(listed.length).toBeGreaterThanOrEqual(6);

  // The Store panel shows every bundled world without their files.
  const rows = page.locator('#storeWorldsBody tr');
  await expect(rows).toHaveCount(listed.length);
  await expect(page.locator('#storeWorldsBody')).toContainText('Ashkelon_city');
  expect(worlds, 'world files fetched to list the worlds').toEqual([]);

  // The live preview needs one world to draw; it starts when scrolled to.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect.poll(() => worlds.length, { timeout: 15000 }).toBe(1);
  await page.waitForLoadState('networkidle');

  expect(worlds).toEqual(['Ashkelon_part.world']);
  expect(worlds).not.toContain(CITY);
});

test('a simulator page downloads only the selected world', async ({ page }) => {
  const worlds = watchWorldRequests(page);
  await page.goto('/html/simulator.html', { waitUntil: 'load' });
  await page.locator('#tiStartBtn').click();
  await page.waitForLoadState('networkidle');

  expect(worlds).toEqual(['circle.world']);
});

test('picking another world downloads that world, once', async ({ page }) => {
  const worlds = watchWorldRequests(page);
  const manifest = page.waitForResponse((r) =>
    r.url().endsWith('/store/manifest.json'),
  );
  await page.goto('/html/traffic.html', { waitUntil: 'load' });
  const { worlds: listed } = (await (await manifest).json()) as Manifest;
  await page.waitForLoadState('networkidle');
  expect(worlds).toEqual(['circle.world']);

  const pick = async (file: string): Promise<void> => {
    await page.locator('#loadWorldBtn').click();
    await page.locator(`#worldPickerList input[value="store:${file}"]`).check();
    await expect(page.locator('#selectedWorldName')).toHaveText(
      file.replace(/\.world$/, ''),
    );
    await page.waitForLoadState('networkidle');
    // Close the picker again.
    await page.locator('#loadWorldBtn').click();
  };

  // All worlds are offered although only one has been downloaded.
  await page.locator('#loadWorldBtn').click();
  await expect(page.locator('#worldPickerList input')).toHaveCount(
    listed.length,
  );
  await page.locator('#loadWorldBtn').click();

  await pick('mirror.world');
  expect(worlds).toEqual(['circle.world', 'mirror.world']);

  // Going back uses the copy in memory.
  await pick('circle.world');
  await pick('mirror.world');
  expect(worlds).toEqual(['circle.world', 'mirror.world']);
});
