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

  for (const width of [900, 1024, 1280, 1918]) {
    test(`the tools cover neither mini-map nor panel at ${width} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      const mini = (await page.locator('#miniMapCanvas').boundingBox())!;
      for (const part of ['.editor-tools', '.tool-options']) {
        const box = (await page.locator(part).boundingBox())!;
        expect(box.x, part).toBeGreaterThanOrEqual(mini.x + mini.width);
        expect(box.x + box.width, part).toBeLessThanOrEqual(width - 320);
        expect(box.y + box.height, part).toBeLessThanOrEqual(800);
      }
    });
  }

  test('a click on the hint line reaches the map', async ({ page }) => {
    const box = (await hint(page).boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    expect((await savedGraph(page)).points).toHaveLength(1);
  });

  test('a path is marked with the mouse alone, and no point is added', async ({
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
    const drawing = await hint(page).textContent();

    await option(page, 'keyS').click();
    await expect(option(page, 'keyS')).toHaveClass(/active/);
    await expect(hint(page)).toHaveText('Click where the path starts');
    await page.mouse.click(400, MIDDLE);
    await expect(option(page, 'keyS')).not.toHaveClass(/active/);
    await expect(hint(page)).toHaveText(drawing!);
    await option(page, 'keyE').click();
    await page.mouse.click(700, MIDDLE);
    await page.mouse.move(700, 200);
    await expect.poll(red).toBeGreaterThan(500);
    await option(page, 'keyC').click();
    await expect.poll(red).toBe(0);
    expect((await savedGraph(page)).points).toHaveLength(2);

    // Pressed twice, or left for another tool: the click draws again.
    await option(page, 'keyS').click();
    await option(page, 'keyS').click();
    await page.mouse.click(550, 200);
    expect((await savedGraph(page)).points).toHaveLength(3);
  });

  test('one-way is one setting, in the panel, above the bar and on O', async ({
    page,
  }) => {
    const oneWay = async (): Promise<boolean> =>
      !!(await savedGraph(page)).segments.at(-1)!.oneWay;
    await page.locator('#wepOneWay').check();
    await expect(option(page, 'keyO')).toHaveAttribute('aria-pressed', 'true');
    await drawRoad(page, 200);
    expect(await oneWay()).toBe(true);
    await option(page, 'keyO').click();
    await expect(page.locator('#wepOneWay')).not.toBeChecked();
    await drawRoad(page, 300);
    expect(await oneWay()).toBe(false);

    // Another tool and back: off in the buttons and off on the map.
    await option(page, 'keyO').click();
    await press(page, 'inspectBtn');
    await expect(option(page, 'keyO')).toHaveCount(0);
    await press(page, 'graphBtn');
    await expect(option(page, 'keyO')).toHaveAttribute('aria-pressed', 'false');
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
