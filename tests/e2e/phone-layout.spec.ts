import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { startTraining } from './uiControls';

/** The phone layout: up to 899 px wide (ts/ui/atoms/breakpoint.ts). */

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };

test.use({ viewport: PHONE, hasTouch: true });

const nav = (page: Page, id: string): Locator =>
  page.locator(`[data-nav="${id}"]`);

const ready = (page: Page): Promise<unknown> =>
  page.waitForFunction(() => '__sim' in window);

interface View {
  zoom: number;
  offset: { x: number; y: number };
}
const view = (page: Page): Promise<View> =>
  page.evaluate(() => {
    const sim = (window as unknown as { __sim: { viewport: View } }).__sim;
    const { zoom, offset } = sim.viewport;
    return { zoom, offset: { x: offset.x, y: offset.y } };
  });

/** Drag one or two fingers from the first points to the last ones. */
async function touch(
  page: Page,
  from: [number, number][],
  to: [number, number][],
): Promise<void> {
  const client = await page.context().newCDPSession(page);
  const send = (
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    points: [number, number][],
  ) =>
    client.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map(([x, y], id) => ({ x, y, id })),
    });
  await send('touchStart', from);
  for (let step = 1; step <= 5; step++) {
    await send(
      'touchMove',
      from.map(([x, y], i) => [
        x + ((to[i][0] - x) * step) / 5,
        y + ((to[i][1] - y) * step) / 5,
      ]),
    );
  }
  await send('touchEnd', []);
}

/**
 * What a finger could hit that is smaller than 44 px, by its text or id. A
 * box to tick counts with the label around it, which is what is tapped.
 */
const smallTargets = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>(
        'button, select, input:not([type="file"], [type="checkbox"], [type="radio"]), label:has(input)',
      ),
    ]
      .filter((el) => {
        if (!el.checkVisibility({ visibilityProperty: true })) return false;
        const { width, height } = el.getBoundingClientRect();
        return width > 0 && (width < 43.5 || height < 43.5);
      })
      .map((el) => {
        const { width, height } = el.getBoundingClientRect();
        return `${el.id || el.className || el.textContent}: ${width}x${height}`;
      }),
  );

/** The document fits, and so does everything that can be used. */
async function expectFits(page: Page): Promise<void> {
  const outside = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const wide = document.documentElement.scrollWidth > width;
    return [
      ...(wide ? ['the page scrolls sideways'] : []),
      ...[...document.querySelectorAll<HTMLElement>('button, input, select')]
        .filter((el) => el.checkVisibility())
        .filter((el) => {
          const box = el.getBoundingClientRect();
          return box.width > 0 && (box.left < -1 || box.right > width + 1);
        })
        .map((el) => el.id || el.className),
    ];
  });
  expect(outside).toEqual([]);
}

/** Page, how to get it going, and its tab buttons with their tabs. */
const PAGES: {
  name: string;
  open: (page: Page) => Promise<unknown>;
  tabs: string[];
  panel: string;
}[] = [
  {
    name: 'training',
    open: (page) => startTraining(page),
    tabs: ['train', 'brain', 'car'],
    panel: 'training-panel',
  },
  {
    name: 'simple road',
    open: (page) => startTraining(page, { simple: true }),
    tabs: ['train', 'brain', 'car'],
    panel: 'training-panel',
  },
  {
    name: 'traffic',
    open: (page) => page.goto('/html/traffic.html'),
    tabs: ['spawn', 'cars', 'brain'],
    panel: 'traffic-panel',
  },
  {
    name: 'rush hour',
    open: (page) => page.goto('/html/rush-hour.html'),
    tabs: ['morning', 'jams', 'legend'],
    panel: 'rush-hour-panel',
  },
  {
    name: 'world editor',
    open: (page) => page.goto('/html/world.html'),
    tabs: ['road'],
    panel: 'world-editor-panel .side-panel',
  },
  {
    name: 'race',
    open: (page) => page.goto('/html/race.html'),
    tabs: [],
    panel: '',
  },
];

for (const { name, open, tabs, panel } of PAGES) {
  for (const size of [PHONE, TABLET]) {
    test(`${name} at ${size.width} px: every sheet fits, opens and closes`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await open(page);
      await ready(page);
      await expectFits(page);
      expect(await smallTargets(page)).toEqual([]);

      for (const tab of tabs) {
        const button = nav(page, tab);
        const body = page.locator(`[data-tab-panel="${tab}"]`);
        await expect(body).toBeHidden();
        await button.tap();
        await expect(body).toBeVisible();
        await expect(button).toHaveAttribute('aria-pressed', 'true');
        await expectFits(page);
        expect(await smallTargets(page)).toEqual([]);
        await button.tap();
        await expect(body).toBeHidden();
        await button.tap();
        await page.locator(`${panel} .sheet-close`).tap();
        await expect(body).toBeHidden();
      }

      const rail = page.locator('.tool-rail');
      await expect(rail).toBeHidden();
      await nav(page, 'tools').tap();
      await expect(rail).toBeVisible();
      const menus = await page
        .locator('.rail-btn:visible')
        .evaluateAll((els) =>
          els.map((el) => (el as HTMLElement).dataset.menu ?? ''),
        );
      expect(menus).not.toContain('keys');
      expect(menus.length).toBeGreaterThan(0);
      for (const menu of menus) {
        await page.locator(`.rail-btn[data-menu="${menu}"]`).tap();
        const sheet = page.locator(`.tool-menu[data-menu="${menu}"]`);
        await expect(sheet).toBeVisible();
        await expect(rail).toBeHidden();
        await expectFits(page);
        expect(await smallTargets(page)).toEqual([]);
        await sheet.locator('.tool-menu-back').tap();
        await expect(rail).toBeVisible();
      }
      await nav(page, 'tools').tap();
      await expect(rail).toBeHidden();
    });
  }
}

test('the map ends where the bottom block begins', async ({ page }) => {
  await startTraining(page);
  const map = (await page.locator('#gameCanvas').boundingBox())!;
  const block = (await page.locator('phone-nav').boundingBox())!;
  expect(map).toEqual({ x: 0, y: 0, width: 390, height: block.y });
  expect(block.y + block.height).toBe(PHONE.height);
  const small = (await page.locator('#cameraCanvas').boundingBox())!;
  expect(small).toEqual({ x: 240, y: 62, width: 140, height: 88 });
  // Clear of the statistics and the playback row, which lie on the block.
  for (const id of ['#statsPanel', '.playback-bar']) {
    const row = (await page.locator(id).boundingBox())!;
    expect(row.y).toBeGreaterThanOrEqual(block.y);
  }
});

test('"Next gen" runs at once', async ({ page }) => {
  await startTraining(page);
  await expect(page.locator('#stat-gen')).toHaveText('0');
  await nav(page, 'next').tap();
  await expect(page.locator('#stat-gen')).toHaveText('1');
});

test('"Add cars" fills the traffic', async ({ page }) => {
  await page.goto('/html/traffic.html');
  await ready(page);
  await page.locator('#loadCarBtn').tap();
  await page
    .locator('#carPickerList input[value="store:right_hand_rule.car"]')
    .check();
  await page.locator('#loadCarBtn').tap();
  await nav(page, 'spawn').tap();
  await page.locator('#trafficSpawnCount').fill('20');
  await page.locator('#trafficSpawnCount').blur();
  await nav(page, 'add').tap();
  await expect(page.locator('#trafficCount')).toHaveText('20 cars');
});

test('the network is drawn only while its sheet is open', async ({ page }) => {
  await startTraining(page);
  const network = page.locator('#networkCanvas');
  await nav(page, 'brain').tap();
  await expect(network).toBeVisible();
  const box = (await network.boundingBox())!;
  expect(box.width).toBe(390);
  expect(box.height).toBeGreaterThan(200);
  await nav(page, 'brain').tap();
  await expect(network).toBeHidden();
});

test('a finger drags the map and two fingers zoom it', async ({ page }) => {
  await page.goto('/html/traffic.html');
  await ready(page);
  const before = await view(page);
  await touch(page, [[200, 500]], [[120, 420]]);
  const dragged = await view(page);
  expect(dragged.offset.x).toBeLessThan(before.offset.x);
  expect(dragged.offset.y).toBeLessThan(before.offset.y);
  expect(dragged.zoom).toBe(before.zoom);
  await touch(
    page,
    [
      [170, 400],
      [220, 400],
    ],
    [
      [80, 400],
      [310, 400],
    ],
  );
  // `zoom` is world pixels per screen pixel.
  expect((await view(page)).zoom).toBeLessThan(dragged.zoom);
});

test('hidden controls leave the map, the bar and the pool', async ({
  page,
}) => {
  await startTraining(page);
  await page.locator('#hideControlsBtn').tap();
  await expect(page.locator('.phone-nav')).toBeHidden();
  await expect(page.locator('#statsPanel')).toBeHidden();
  await expect(page.locator('#poolStatsPanel')).toBeVisible();
  await expectFits(page);
  await page.locator('#quickActionBtn').tap();
  await expect(page.locator('#stat-gen')).toHaveText('1');
  await page.locator('#hideControlsBtn').tap();
  await expect(page.locator('.phone-nav')).toBeVisible();
});

test('the editor has two tools, and leaves one a phone lacks', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/html/world.html');
  await ready(page);
  await page.locator('#stopBtn').click();
  await page.setViewportSize(PHONE);
  await expect(nav(page, 'graph')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.editor-hint')).toHaveText(
    'Tap the map to draw roads',
  );
  await nav(page, 'inspect').tap();
  await expect(nav(page, 'inspect')).toHaveAttribute('aria-pressed', 'true');
  await expect(nav(page, 'graph')).toHaveAttribute('aria-pressed', 'false');
});

test('the race: order and restart, and nothing extra with phone tilt', async ({
  page,
}) => {
  await page.goto('/html/race.html');
  await ready(page);
  await expect(page.locator('#statistics .stat')).toHaveCount(1);
  await expect(page.locator('#restartRaceBtn')).toBeHidden();
  await expect(page.locator('#counter')).toHaveText('', { timeout: 15000 });
  await nav(page, 'restart').tap();
  await expect(page.locator('#counter')).not.toHaveText('');
  await page.goto('/html/race.html?mode=phone');
  await ready(page);
  await expect(page.locator('phone-nav')).toHaveCount(0);
  const camera = (await page.locator('#cameraCanvas').boundingBox())!;
  expect([camera.width, camera.height]).toEqual([390, 844]);
});

test('1280 to 390 and back keeps the run, the tab and the pool size', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await startTraining(page);
  await page.locator('#nextGenBtn').click();
  await page.locator('[data-tab="car"]').click();
  const mapSize = (): Promise<number[]> =>
    page
      .locator('#gameCanvas')
      .evaluate((el: HTMLCanvasElement) => [el.width, el.height]);
  await expect.poll(mapSize).toEqual([960, 720]);
  await expect(page.locator('#miniMapCanvas')).toBeVisible();

  await page.setViewportSize(PHONE);
  await expect.poll(mapSize).toEqual([390, 680]);
  await expect(page.locator('#miniMapCanvas')).toBeHidden();
  await expect(page.locator('#stat-gen')).toHaveText('1');
  await nav(page, 'train').tap();
  await expect(page.locator('#poolCount')).toHaveValue('3');
  await nav(page, 'car').tap();

  await page.setViewportSize({ width: 1280, height: 720 });
  await expect.poll(mapSize).toEqual([960, 720]);
  await expect(page.locator('#miniMapCanvas')).toBeVisible();
  await expect(page.locator('phone-nav')).toBeHidden();
  await expect(page.locator('[data-tab="car"]')).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.locator('#stat-gen')).toHaveText('1');
  await expect(page.locator('#poolCount')).toHaveValue('3');
});
