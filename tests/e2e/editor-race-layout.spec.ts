import { test, expect, type Page } from '@playwright/test';
import { nextDraw, press, runFrames } from './uiControls.js';

/** The layout of the world editor and of the race page, and what it offers. */

const bitmap = (page: Page, id: string): Promise<[number, number]> =>
  page.evaluate((canvasId) => {
    const canvas = document.getElementById(canvasId) as HTMLCanvasElement;
    return [canvas.width, canvas.height];
  }, id);

/** The box on the screen; the bitmap must have the same size (clicks). */
async function boxOf(
  page: Page,
  id: string,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = (await page.locator(`#${id}`).boundingBox())!;
  expect(await bitmap(page, id), id).toEqual([box.width, box.height]);
  return box;
}

test.describe('World editor', () => {
  const MIDDLE = 360;
  const option = (page: Page, id: string) =>
    page.locator(`[data-option="${id}"]`);
  const hint = (page: Page) => page.locator('.editor-hint');

  test.beforeEach(async ({ page }) => {
    await page.goto('/html/world.html');
    await page.locator('#editorToolbar .editor-mode-btn').first().waitFor();
    await press(page, 'disposeBtn');
  });

  const savedGraph = async (
    page: Page,
  ): Promise<{ points: unknown[]; segments: { oneWay?: boolean }[] }> => {
    const download = page.waitForEvent('download');
    await press(page, 'saveBtn');
    await download;
    return page.evaluate(
      () => JSON.parse(localStorage.getItem('editorWorld')!).graph,
    );
  };

  const drawRoad = async (page: Page, y: number): Promise<void> => {
    await page.mouse.click(400, y);
    await page.mouse.click(700, y);
    await page.mouse.click(700, y + 60, { button: 'right' });
  };

  test('the map has the room beside the panel, also after a resize', async ({
    page,
  }) => {
    expect(await boxOf(page, 'myCanvas')).toMatchObject({
      x: 0,
      y: 0,
      width: 960,
      height: 720,
    });
    expect(await boxOf(page, 'miniMapCanvas')).toMatchObject({
      x: 16,
      y: 524,
      width: 180,
      height: 180,
    });
    await page.setViewportSize({ width: 1500, height: 800 });
    await expect.poll(() => bitmap(page, 'myCanvas')).toEqual([1180, 800]);
    await boxOf(page, 'myCanvas');
  });

  for (const width of [900, 1024, 1280, 1500, 1918]) {
    test(`the tools cover neither mini-map, scale label nor panel at ${width} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      const mini = (await page.locator('#miniMapCanvas').boundingBox())!;
      await press(page, 'corridorBtn');
      for (const part of ['.editor-tools', '.tool-options']) {
        const box = (await page.locator(part).boundingBox())!;
        // The scale label is about 80 px wide, 16 px from the mini-map.
        expect(box.x, part).toBeGreaterThanOrEqual(mini.x + mini.width + 96);
        expect(box.x + box.width, part).toBeLessThanOrEqual(width - 320);
        expect(box.y + box.height, part).toBeLessThanOrEqual(800);
      }
    });
  }

  test('the save icon moves under the pointer', async ({ page }) => {
    const line = page.locator('#saveBtn .ic-save-line');
    await expect(line).toHaveCSS('opacity', '0');
    await page.locator('#saveBtn').hover();
    await expect(line).toHaveCSS('opacity', '1');
    await expect(line).toHaveCSS('animation-name', 'ic-save-write');
    await expect(page.locator('#saveBtn .ic-save-shutter')).not.toHaveCSS(
      'transform',
      'none',
    );
  });

  test('a click on the hint line reaches the map', async ({ page }) => {
    const box = (await hint(page).boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    expect((await savedGraph(page)).points).toHaveLength(1);
  });

  test('S and E take the road point nearest to the pointer, C clears the path', async ({
    page,
  }) => {
    /** The path is the only red thing on this map. */
    const red = (): Promise<number> =>
      page.evaluate(() => {
        const canvas = document.getElementById('myCanvas') as HTMLCanvasElement;
        const { data } = canvas
          .getContext('2d')!
          .getImageData(0, 0, canvas.width, canvas.height);
        let count = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] > 150 && data[i + 1] < 110 && data[i + 2] < 110) count++;
        }
        return count;
      });
    await drawRoad(page, MIDDLE);
    // Beside the road and away from its ends: no point is under the pointer.
    await page.mouse.move(450, MIDDLE + 40);
    await page.keyboard.press('s');
    await page.mouse.move(650, MIDDLE - 40);
    await page.keyboard.press('e');
    await page.mouse.move(700, 200);
    await expect.poll(red).toBeGreaterThan(500);
    await page.keyboard.press('c');
    await expect.poll(red).toBe(0);
    expect((await savedGraph(page)).points).toHaveLength(2);
  });

  test('Draw has no buttons above the tools; the Keys menu explains the path', async ({
    page,
  }) => {
    await expect(page.locator('.tool-option')).toHaveCount(0);
    await expect(page.locator('tool-options')).toBeHidden();
    await expect(hint(page)).toBeVisible();
    await page.locator('.rail-btn[data-menu="keys"]').click();
    for (const [key, text] of [
      ['keyS', 'nearest to the pointer'],
      ['keyE', 'nearest to the pointer'],
      ['keyC', 'Clear the path'],
      ['keyO', 'One-way roads'],
      ['keyH', 'hard separation'],
    ]) {
      await expect(
        page.locator('.menu-row', { has: page.locator(`#${key}`) }),
      ).toContainText(text);
    }
    // The row of a mode switches it, together with the panel.
    const row = (key: string) =>
      page.locator('.menu-row', { has: page.locator(`#${key}`) });
    await row('keyO').click();
    await expect(page.locator('#keyO')).toHaveClass(/active/);
    await expect(page.locator('#wepOneWay')).toBeChecked();
    await page.locator('#wepOneWay').uncheck();
    await expect(page.locator('#keyO')).not.toHaveClass(/active/);

    await page.locator('#corridorBtn').click();
    await expect(option(page, 'keyT')).toBeVisible();
    await expect(page.locator('#keyO')).toHaveCount(0);
    // The click on the tool closed the menu.
    await page.locator('.rail-btn[data-menu="keys"]').click();
    await row('keyT').click();
    await expect(option(page, 'keyT')).toHaveAttribute('aria-pressed', 'true');
  });

  test('the panel shows the keys O and H while Draw answers them', async ({
    page,
  }) => {
    const key = (id: string) =>
      page.locator('.menu-row', { has: page.locator(`#${id}`) }).locator('kbd');
    await expect(key('wepOneWay')).toHaveText('O');
    await expect(key('wepSeparated')).toHaveText('H');
    await expect(key('wepOneWay')).toBeVisible();
    await expect(key('wepBridge')).toHaveCount(0);
    await press(page, 'inspectBtn');
    await expect(key('wepOneWay')).toBeHidden();
    await press(page, 'graphBtn');
    await expect(key('wepSeparated')).toBeVisible();
  });

  test('one-way is one setting, in the panel and on O, and another tool ends it', async ({
    page,
  }) => {
    const oneWay = async (): Promise<boolean> =>
      !!(await savedGraph(page)).segments.at(-1)!.oneWay;
    const control = page.locator('#wepOneWay');
    await control.check();
    await drawRoad(page, 200);
    expect(await oneWay()).toBe(true);
    await control.uncheck();
    await drawRoad(page, 300);
    expect(await oneWay()).toBe(false);
    await page.keyboard.down('o');
    await expect(control).toBeChecked();
    await page.keyboard.up('o');
    await expect(control).not.toBeChecked();

    // Another tool and back: off in the panel and off on the map.
    await control.check();
    await press(page, 'inspectBtn');
    await press(page, 'graphBtn');
    await expect(control).not.toBeChecked();
    await drawRoad(page, 400);
    expect(await oneWay()).toBe(false);
  });
});

test.describe('Race', () => {
  test('3D fills the window with the map as an inset; the button swaps them', async ({
    page,
  }) => {
    await page.goto('/html/race.html');
    await runFrames(page, 2);
    const full = { x: 0, y: 0, width: 1280, height: 720 };
    const inset = { x: 944, y: 16, width: 320, height: 200 };
    expect(await boxOf(page, 'cameraCanvas')).toEqual(full);
    expect(await boxOf(page, 'gameCanvas')).toEqual(inset);
    const list = (await page.locator('#statistics').boundingBox())!;
    expect(list).toMatchObject({ x: 944, y: 232, width: 320 });

    // Nothing lies over the button, and the inset is above the large view.
    await page.locator('#swapViewsBtn').click();
    await nextDraw(page);
    expect(await boxOf(page, 'gameCanvas')).toEqual(full);
    expect(await boxOf(page, 'cameraCanvas')).toEqual(inset);
    const top = await page.evaluate(
      () => document.elementFromPoint(960, 120)?.id,
    );
    expect(top).toBe('cameraCanvas');

    await page.setViewportSize({ width: 1500, height: 800 });
    await expect.poll(() => bitmap(page, 'gameCanvas')).toEqual([1500, 800]);

    await press(page, 'showCameraView');
    await expect(page.locator('#cameraCanvas')).toBeHidden();
    await expect(page.locator('#swapViewsBtn')).toBeHidden();
  });

  for (const mode of ['camera', 'phone']) {
    test(`?mode=${mode} keeps its one 3D view`, async ({ page }) => {
      await page.goto(`/html/race.html?mode=${mode}`);
      await runFrames(page, 2);
      expect(await bitmap(page, 'cameraCanvas')).toEqual([1280, 720]);
      expect((await bitmap(page, 'gameCanvas'))[1]).toBe(0);
      await expect(page.locator('#swapViewsBtn')).toBeHidden();
      await expect(page.locator('layout-toolbar')).toBeHidden();
      await expect(page.locator('.rail-btn[data-menu="view"]')).toBeHidden();
    });
  }
});
