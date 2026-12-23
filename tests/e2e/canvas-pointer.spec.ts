import { test, expect, type Page } from '@playwright/test';
import {
  nextDraw,
  pickCar,
  press,
  readSim,
  runFrames,
  startTraining,
} from './uiControls.js';

/**
 * A click lands on the world point that is drawn under the pointer.
 *
 * `Viewport.getMouse` and `MiniMap` read `offsetX` / `offsetY` as bitmap
 * pixels. A canvas whose CSS size differs from its bitmap size (or that has a
 * border) still looks right, but every click misses. The expected point is
 * therefore worked out here from the canvas as it is on the screen.
 */

interface WorldPoint {
  x: number;
  y: number;
}

/** Where on a canvas to click, as parts of its width and height. */
interface Spot {
  x: number;
  y: number;
}

/** Click a spot of a canvas; fails when something else covers it. */
async function clickSpot(page: Page, id: string, spot: Spot): Promise<void> {
  const canvas = page.locator(`#${id}`);
  const box = (await canvas.boundingBox())!;
  await canvas.click({
    position: {
      x: Math.round(box.width * spot.x),
      y: Math.round(box.height * spot.y),
    },
  });
}

/**
 * Remember the next press on the canvas: the view it was made in, and where
 * the view is right after the page has handled it.
 */
async function recordClick(page: Page, id: string): Promise<void> {
  await page.evaluate((canvasId) => {
    const w = window as unknown as {
      __click: unknown;
      __center: WorldPoint;
      __sim: {
        viewport: {
          zoom: number;
          offset: WorldPoint;
          getMouse(e: MouseEvent): WorldPoint;
        } | null;
        miniMap?: { getScaler(): number };
      };
    };
    const canvas = document.getElementById(canvasId) as HTMLCanvasElement;
    canvas.addEventListener(
      'mousedown',
      (e) => {
        const { viewport, miniMap } = w.__sim;
        const rect = canvas.getBoundingClientRect();
        // Bitmap pixels from the middle of the picture to the pointer.
        const dx = ((e.clientX - rect.left) / rect.width - 0.5) * canvas.width;
        const dy = ((e.clientY - rect.top) / rect.height - 0.5) * canvas.height;
        const { zoom, offset } = viewport!;
        const scaler = miniMap!.getScaler();
        const mouse = viewport!.getMouse(e);
        w.__click = {
          map: { x: dx * zoom - offset.x, y: dy * zoom - offset.y },
          miniMap: { x: dx / scaler - offset.x, y: dy / scaler - offset.y },
          mouse: { x: mouse.x, y: mouse.y },
        };
      },
      { capture: true, once: true },
    );
    window.addEventListener(
      'mousedown',
      () => {
        const { offset } = w.__sim.viewport!;
        w.__center = { x: -offset.x, y: -offset.y };
      },
      { once: true },
    );
  }, id);
}

const lastClick = (
  page: Page,
): Promise<{ map: WorldPoint; miniMap: WorldPoint; mouse: WorldPoint }> =>
  page.evaluate(
    () =>
      (
        window as unknown as {
          __click: { map: WorldPoint; miniMap: WorldPoint; mouse: WorldPoint };
        }
      ).__click,
  );

/** Within one screen pixel, in world units. */
function expectSamePoint(
  actual: WorldPoint,
  expected: WorldPoint,
  worldPerPixel: number,
): void {
  expect(Math.abs(actual.x - expected.x)).toBeLessThanOrEqual(worldPerPixel);
  expect(Math.abs(actual.y - expected.y)).toBeLessThanOrEqual(worldPerPixel);
}

const MAP_SPOT: Spot = { x: 0.35, y: 0.6 };
const MINI_MAP_SPOT: Spot = { x: 0.7, y: 0.3 };

const zoomOf = (page: Page): Promise<number> =>
  readSim(page, (sim) => sim.viewport.zoom);

async function expectMapClick(page: Page): Promise<void> {
  await recordClick(page, 'gameCanvas');
  await clickSpot(page, 'gameCanvas', MAP_SPOT);
  const { map, mouse } = await lastClick(page);
  expectSamePoint(mouse, map, await zoomOf(page));
}

/** A click on the mini-map moves the view to the point under the pointer. */
async function expectMiniMapClick(page: Page): Promise<void> {
  await recordClick(page, 'miniMapCanvas');
  await clickSpot(page, 'miniMapCanvas', MINI_MAP_SPOT);
  const { miniMap } = await lastClick(page);
  const center = await page.evaluate(
    () => (window as unknown as { __center: WorldPoint }).__center,
  );
  const scaler = await readSim(page, (sim) => sim.miniMap.getScaler());
  expectSamePoint(center, miniMap, 1 / scaler);
}

/** Check both canvases with the map large, then with the 3D view large. */
async function expectBothLayouts(page: Page): Promise<void> {
  for (const layout of ['layoutTopBig', 'layoutCameraBig']) {
    await test.step(layout, async () => {
      await press(page, layout);
      // The new sizes are applied by the next drawn frame.
      await nextDraw(page);
      await expectMiniMapClick(page);
      await expectMapClick(page);
    });
  }
}

test('training: map and mini-map clicks hit what is drawn', async ({
  page,
}) => {
  await startTraining(page);
  await expectBothLayouts(page);
});

test('simple road: map clicks hit what is drawn', async ({ page }) => {
  await startTraining(page, { simple: true });
  for (const layout of ['layoutTopBig', 'layoutCameraBig']) {
    await press(page, layout);
    await nextDraw(page);
    await expectMapClick(page);
  }
});

test('traffic: a car is placed on the point that was clicked', async ({
  page,
}) => {
  await page.goto('/html/traffic.html');
  await runFrames(page, 2);
  await pickCar(page, 'right_hand_rule.car');
  await press(page, 'loopPauseBtn');

  for (const layout of ['layoutTopBig', 'layoutCameraBig']) {
    await press(page, layout);
    await nextDraw(page);
    await expectMiniMapClick(page);
    await recordClick(page, 'gameCanvas');
    await clickSpot(page, 'gameCanvas', MAP_SPOT);
    const { map } = await lastClick(page);
    const car = await page.evaluate(() => {
      const panel = document.querySelector('traffic-panel') as unknown as {
        getSelectedCar(): WorldPoint;
      };
      const { x, y } = panel.getSelectedCar();
      return { x, y };
    });
    expectSamePoint(car, map, await zoomOf(page));
  }
});

test('human training: map clicks hit what is drawn', async ({ page }) => {
  await page.goto('/html/human-training.html');
  await page.locator('#htcStartBtn').click();
  await runFrames(page, 2);
  await expectBothLayouts(page);
});

test('world editor: a road point is placed where the map was clicked', async ({
  page,
}) => {
  await page.goto('/html/world.html');
  await page.locator('#editorToolbar .editor-mode-btn').first().waitFor();
  await press(page, 'disposeBtn');

  /** The saved points, relative to the middle of the view, in pixels. */
  const savedPoints = async (): Promise<WorldPoint[]> => {
    const download = page.waitForEvent('download');
    await press(page, 'saveBtn');
    await download;
    return page.evaluate(() => {
      const { graph, zoom, offset } = JSON.parse(
        localStorage.getItem('editorWorld')!,
      ) as {
        graph: { points: WorldPoint[] };
        zoom: number;
        offset: WorldPoint;
      };
      return graph.points.map((p) => ({
        x: (p.x + offset.x) / zoom,
        y: (p.y + offset.y) / zoom,
      }));
    });
  };

  const map = (await page.locator('#myCanvas').boundingBox())!;
  await clickSpot(page, 'myCanvas', { x: 0.45, y: 0.6 });
  const [placed] = await savedPoints();
  expectSamePoint(
    placed,
    { x: map.width * (0.45 - 0.5), y: map.height * (0.6 - 0.5) },
    1,
  );

  // A click on the mini-map moves the view, and with it the point: by the
  // clicked distance from the middle of the mini-map, at its scale (0.02).
  const spot = { x: 0.4, y: 0.7 };
  const mini = (await page.locator('#miniMapCanvas').boundingBox())!;
  await clickSpot(page, 'miniMapCanvas', spot);
  const [moved] = await savedPoints();
  expectSamePoint(
    moved,
    {
      x: placed.x - (mini.width * (spot.x - 0.5)) / 0.02,
      y: placed.y - (mini.height * (spot.y - 0.5)) / 0.02,
    },
    1 / 0.02,
  );
});
