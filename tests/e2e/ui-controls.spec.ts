import { test, expect, type Page } from '@playwright/test';
import {
  applyCarEdits,
  nextDraw,
  openControl,
  pickCar,
  pickWorld,
  press,
  readSim,
  runFrames,
  setNumber,
  startTraining,
} from './uiControls.js';

/**
 * What every control of the simulator pages does, checked on the real pages.
 *
 * The assertions are about effects (cars, saved data, what is drawn), never
 * about where a control is or how it looks, so they hold through a redesign.
 * Getting to a control is the job of `uiControls.ts`.
 */

const CAR = 'right_hand_rule.car';

const elapsedFrames = (page: Page): Promise<number> =>
  readSim(page, (sim) => sim.loopState.elapsedFrames);

async function expectPaused(page: Page): Promise<void> {
  const before = await elapsedFrames(page);
  await page.waitForTimeout(250);
  expect(await elapsedFrames(page), 'steps while paused').toBe(before);
}

/**
 * Start again with canvases that Chrome draws on the CPU from the first frame.
 * Otherwise it moves a canvas there after some read-backs, and every smoothed
 * edge changes in the middle of the test.
 */
async function startReadable(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const proto = HTMLCanvasElement.prototype as unknown as {
      getContext(type: string, options?: object): unknown;
    };
    const original = proto.getContext;
    proto.getContext = function (type, options) {
      return original.call(this, type, {
        ...options,
        willReadFrequently: true,
      });
    };
  });
  await startTraining(page);
}

/** Remember what the map shows, for `changedPixels`. */
const rememberMap = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const canvas = document.getElementById('gameCanvas') as HTMLCanvasElement;
    (window as unknown as { __map: ImageData }).__map = canvas
      .getContext('2d')!
      .getImageData(0, 0, canvas.width, canvas.height);
  });

/** How many map pixels differ from the remembered picture. */
const changedPixels = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const canvas = document.getElementById('gameCanvas') as HTMLCanvasElement;
    const now = canvas
      .getContext('2d')!
      .getImageData(0, 0, canvas.width, canvas.height).data;
    const then = (window as unknown as { __map: ImageData }).__map.data;
    let count = 0;
    for (let i = 0; i < now.length; i += 4) {
      if (
        now[i] !== then[i] ||
        now[i + 1] !== then[i + 1] ||
        now[i + 2] !== then[i + 2]
      ) {
        count++;
      }
    }
    return count;
  });

/** Rendered area of a canvas, in square pixels. */
const area = async (page: Page, canvasId: string): Promise<number> => {
  const box = await page.locator(`#${canvasId}`).boundingBox();
  return box ? box.width * box.height : 0;
};

/** The page hides the whole group this control belongs to. */
const groupIsHidden = (page: Page, id: string): Promise<boolean> =>
  page
    .locator(`world-setup #${id}`)
    .evaluate(
      (el) => el.closest<HTMLElement>('[data-group]')!.style.display === 'none',
    );

const stat = async (page: Page, id: string): Promise<number> =>
  Number(await page.locator(`#${id}`).textContent());

/** Click the map. No toolbar covers its middle. */
const clickMap = (page: Page): Promise<void> =>
  page.locator('#gameCanvas').click();

test.describe('Training', () => {
  test.beforeEach(({ page }) => startTraining(page));

  test('the pause button and a click on the map pause and resume', async ({
    page,
  }) => {
    await press(page, 'loopPauseBtn');
    await expectPaused(page);
    await press(page, 'loopPauseBtn');
    await runFrames(page, 10);

    await clickMap(page);
    await expectPaused(page);
    await clickMap(page);
    await runFrames(page, 10);
  });

  test('reset sets the elapsed time to zero', async ({ page }) => {
    const time = page.locator('#elapsedTimeDisplay');
    await expect(time).toHaveText('00:00:01');
    await press(page, 'loopPauseBtn');
    await press(page, 'resetTimeBtn');
    await expect(time).toHaveText('00:00:00');
    expect(await elapsedFrames(page)).toBe(0);
  });

  test('the draw interval draws one of every N frames', async ({ page }) => {
    /** Frames drawn while the simulation makes 60 steps. */
    const drawsIn60Steps = async (): Promise<number> => {
      await page.evaluate(() => {
        const w = window as unknown as {
          __draws: number;
          __counted?: boolean;
          __sim: { viewport: { reset(): void } };
        };
        w.__draws = 0;
        if (w.__counted) return;
        w.__counted = true;
        // Every drawn frame starts with one viewport reset.
        const { viewport } = w.__sim;
        const reset = viewport.reset.bind(viewport);
        viewport.reset = () => {
          w.__draws++;
          reset();
        };
      });
      await runFrames(page, 60);
      return page.evaluate(
        () => (window as unknown as { __draws: number }).__draws,
      );
    };

    expect(await drawsIn60Steps()).toBeGreaterThanOrEqual(60);
    await setNumber(page, 'renderInterval', 10);
    const draws = await drawsIn60Steps();
    expect(draws).toBeGreaterThanOrEqual(5);
    expect(draws).toBeLessThanOrEqual(12);
  });

  test('the border modes damage, ignore and bump cars', async ({ page }) => {
    // Three generations have to drive until cars crash: 30 s on a busy machine.
    test.slow();
    const anyDamaged = (): Promise<boolean> =>
      readSim(page, (sim) => sim.session.cars.some((c) => c.damaged));

    // Damage is the default: cars that hit a border stay dead.
    await expect.poll(() => stat(page, 'stat-dead')).toBeGreaterThan(0);

    await press(page, 'borderModeNone');
    await press(page, 'nextGenBtn');
    await runFrames(page, 250);
    expect(await anyDamaged(), 'damaged without borders').toBe(false);
    expect(await stat(page, 'stat-dead')).toBe(0);

    // Collision: a hit lasts one step, then the car drives on.
    await press(page, 'borderModeCollision');
    await press(page, 'nextGenBtn');
    await page.waitForFunction(() =>
      (
        window as unknown as {
          __sim: { session: { cars: { damaged: boolean }[] } };
        }
      ).__sim.session.cars.some((c) => c.damaged),
    );
    await runFrames(page, 30);
    expect(await stat(page, 'stat-dead')).toBe(0);
    expect(await stat(page, 'stat-alive')).toBe(61);

    await press(page, 'borderModeDamage');
    await press(page, 'nextGenBtn');
    await expect.poll(() => stat(page, 'stat-dead')).toBeGreaterThan(0);
  });

  test('the view follows the best car, the user car or nothing', async ({
    page,
  }) => {
    // Different brains often press the same keys, and then their cars are at
    // exactly the same place. With this seed the three best cars are apart from
    // step 460 on, and the second one keeps driving. By then they are also far
    // from the start, where the user car stays.
    await startTraining(page, { seed: 2053 });
    // Most of the way is not drawn, which takes a fraction of the time.
    await setNumber(page, 'renderInterval', 50);
    await runFrames(page, 500);
    await setNumber(page, 'renderInterval', 1);
    /** Which of the candidates the middle of the map is on. */
    const followed = (): Promise<string[]> =>
      readSim(page, (sim) => {
        const at = (car: { x: number; y: number } | undefined): boolean =>
          !!car &&
          car.x === -sim.viewport.offset.x &&
          car.y === -sim.viewport.offset.y;
        const names: string[] = [];
        sim.session.bestPool.forEach((car, i) => {
          if (at(car)) names.push(`best ${i + 1}`);
        });
        if (at(sim.session.cars.find((c) => c.type === 'KEYS')))
          names.push('user car');
        return names;
      });

    await expect.poll(followed).toEqual(['best 1']);
    await press(page, 'bestTrackingCarNext');
    await expect.poll(followed).toEqual(['best 2']);
    await press(page, 'bestTrackingCarNext');
    await expect.poll(followed).toEqual(['best 3']);
    await press(page, 'bestTrackingCarPrev');
    await expect.poll(followed).toEqual(['best 2']);

    await press(page, 'trackModeKeys');
    await expect.poll(followed).toEqual(['user car']);

    await press(page, 'trackModeBest');
    await expect.poll(followed).toEqual(['best 2']);
    await press(page, 'trackModeNone');
    await runFrames(page, 2);
    const offset = (): Promise<{ x: number; y: number }> =>
      readSim(page, ({ viewport }) => ({
        x: viewport.offset.x,
        y: viewport.offset.y,
      }));
    const before = await offset();
    await runFrames(page, 60);
    expect(await offset(), 'the view moved with tracking off').toEqual(before);
    expect(await followed()).toEqual([]);
  });

  test('the wheel zooms in mouse mode and pans in touchpad mode', async ({
    page,
  }) => {
    await press(page, 'loopPauseBtn');
    const view = (): Promise<{ zoom: number; x: number; y: number }> =>
      readSim(page, ({ viewport }) => ({
        zoom: viewport.zoom,
        x: viewport.offset.x,
        y: viewport.offset.y,
      }));
    const scroll = async (): Promise<void> => {
      await page.locator('#gameCanvas').hover();
      await page.mouse.wheel(0, 100);
    };

    await press(page, 'viewportModeTouchpad');
    const start = await view();
    await scroll();
    await expect.poll(async () => (await view()).y).not.toBe(start.y);
    const panned = await view();
    expect(panned.zoom).toBe(start.zoom);

    await press(page, 'viewportModeMouse');
    await scroll();
    await expect
      .poll(async () => (await view()).zoom)
      .toBeGreaterThan(panned.zoom);
    expect((await view()).y).toBe(panned.y);
  });

  test('each layer button switches its layer and remembers it', async ({
    page,
  }) => {
    await startReadable(page);
    await press(page, 'loopPauseBtn');
    await nextDraw(page);
    const stored = (layer: string): Promise<boolean> =>
      page.evaluate(
        (id) => JSON.parse(localStorage.getItem('sim:worldLayers')!)[id],
        layer,
      );
    const shown = (): Promise<Record<string, boolean>> =>
      readSim(page, (sim) => ({ ...sim.worldLayers }));

    await openControl(page, 'worldLayersToolbar');
    // This world has something to draw in these layers.
    const drawn = ['roads', 'itemBases', 'trees', 'buildings'];
    for (const layer of [
      'roads',
      'markings',
      'corridors',
      'itemBases',
      'trees',
      'buildings',
    ]) {
      const button = page.locator(`#worldLayersToolbar [data-layer=${layer}]`);
      const was = (await shown())[layer];
      await rememberMap(page);

      await button.click();
      expect((await shown())[layer], layer).toBe(!was);
      expect(await stored(layer), layer).toBe(!was);
      if (drawn.includes(layer)) {
        await expect
          .poll(() => changedPixels(page), layer)
          .toBeGreaterThan(300);
      }

      await button.click();
      expect((await shown())[layer], layer).toBe(was);
      await expect.poll(() => changedPixels(page), layer).toBe(0);
    }
  });

  test('the heatmap paints where cars have been', async ({ page }) => {
    await startReadable(page);
    await press(page, 'showHeatmapBtn');
    await runFrames(page, 60);
    await press(page, 'loopPauseBtn');
    await nextDraw(page);
    await rememberMap(page);
    await press(page, 'showHeatmapBtn');
    await expect.poll(() => changedPixels(page)).toBeGreaterThan(300);
  });

  test('each view can be switched off and on again', async ({ page }) => {
    for (const [button, canvasId] of [
      ['showCameraView', 'cameraCanvas'],
      ['showVisualizer', 'networkCanvas'],
      ['showMiniMap', 'miniMapCanvas'],
    ]) {
      const canvas = page.locator(`#${canvasId}`);
      // Which state is the first one is a matter of layout.
      const was = await canvas.isVisible();
      await press(page, button);
      await expect(canvas).toBeVisible({ visible: !was });
      await press(page, button);
      await expect(canvas).toBeVisible({ visible: was });
      await expect(page.locator('#gameCanvas')).toBeVisible();
    }
  });

  test('the layouts swap which view is large', async ({ page }) => {
    const mapIsLarger = async (): Promise<boolean> =>
      (await area(page, 'gameCanvas')) > (await area(page, 'cameraCanvas'));
    expect(await mapIsLarger()).toBe(true);
    await press(page, 'layoutCameraBig');
    await expect.poll(mapIsLarger).toBe(false);
    await press(page, 'layoutTopBig');
    await expect.poll(mapIsLarger).toBe(true);
  });

  test('idle freezes the cars farther behind than the distance', async ({
    page,
  }) => {
    // The best car must be more than 200 px ahead of the ones at the start.
    await runFrames(page, 300);
    const frozen = page.locator('#stat-frozen');
    const some = /^[1-9]\d*$/;
    await expect(frozen).not.toHaveText(some);

    await press(page, 'stat-frozen-row');
    await setNumber(page, 'idleRange', 200);
    await expect(frozen).toHaveText(some);
    await setNumber(page, 'idleRange', 20000);
    await expect(frozen).toHaveText('0');
    await setNumber(page, 'idleRange', 200);
    await expect(frozen).toHaveText(some);

    await press(page, 'stat-frozen-row');
    await expect(frozen).not.toHaveText(some);
  });

  test('the Idle cell, the Settings menu and the session agree', async ({
    page,
  }) => {
    const session = (): Promise<[boolean, number]> =>
      page.evaluate(() => {
        const { idleEnabled, settings } = (
          window as unknown as {
            __sim: {
              session: {
                idleEnabled: boolean;
                settings: { idleRange: number };
              };
            };
          }
        ).__sim.session;
        return [idleEnabled, settings.idleRange];
      });
    const cell = page.locator('#stat-frozen-row');
    const box = page.locator('#settingFreeze');
    await expect(cell).toContainText('Off');

    await press(page, 'stat-frozen-row');
    await expect(box).toBeChecked();
    expect((await session())[0]).toBe(true);
    await setNumber(page, 'settingIdleRange', 2400);
    expect(await session()).toEqual([true, 2400]);
    await expect(page.locator('#idleRange')).toHaveValue('2400');

    await press(page, 'settingFreeze');
    expect(await session()).toEqual([false, 2400]);
    await expect(cell).toHaveClass(/disabled/);

    // The start dialog sets the distance too.
    await press(page, 'newTrainingBtn');
    await page.locator('#tiIdleRange').fill('3000');
    await page.locator('#tiStartBtn').click();
    expect(await session()).toEqual([false, 3000]);
    await expect(page.locator('#settingIdleRange')).toHaveValue('3000');
  });

  test('the side panel can be hidden, and the small view made large', async ({
    page,
  }) => {
    const box = async (id: string) =>
      (await page.locator(`#${id}`).boundingBox())!;
    const windowWidth = page.viewportSize()!.width;
    const panel = page.locator('training-panel');
    const swap = page.locator('#swapViewsBtn');

    // The 3D view sits on the panel; the button there swaps the two.
    expect((await box('cameraCanvas')).x).toBe((await panel.boundingBox())!.x);
    await swap.click();
    await expect(page.locator('#layoutCameraBig')).toHaveClass(/active/);
    await expect
      .poll(async () => {
        const map = await box('gameCanvas');
        return map.height < (await box('cameraCanvas')).height;
      })
      .toBe(true);

    // Without the panel the small map has no place.
    await press(page, 'showSidePanel');
    await expect(panel).toBeHidden();
    await expect(swap).toBeHidden();
    await expect(page.locator('#gameCanvas')).toBeHidden();
    await expect
      .poll(async () => (await box('cameraCanvas')).width)
      .toBe(windowWidth);
    await press(page, 'layoutTopBig');
    await expect
      .poll(
        async () => (await page.locator('#gameCanvas').boundingBox())?.width,
      )
      .toBe(windowWidth);

    await press(page, 'showSidePanel');
    await expect(panel).toBeVisible();
    await expect(page.locator('#cameraCanvas')).toBeVisible();
  });

  test('hidden controls leave the map, the bar and the pool', async ({
    page,
  }) => {
    const windowWidth = page.viewportSize()!.width;
    const mapWidth = async () =>
      (await page.locator('#gameCanvas').boundingBox())?.width;
    const panel = page.locator('training-panel');
    const rows = page.locator('#poolTableBody tr');
    const toggle = page.locator('#hideControlsBtn');
    const generation = page.locator('#stat-gen');
    const before = await mapWidth();
    await expect(rows).toHaveCount(3);
    await press(page, 'loopPauseBtn');
    await rows.nth(1).click();
    await page.locator('[data-tab="car"]').click();

    await toggle.click();
    await expect.poll(mapWidth).toBe(windowWidth);
    for (const id of [
      'loadWorldBtn',
      'statsPanel',
      'nextGenBtn',
      'carHeight',
    ]) {
      await expect(page.locator(`#${id}`)).toBeHidden();
    }
    await expect(page.locator('.tool-rail')).toBeHidden();
    await expect(page.locator('.panel-tabs')).toBeHidden();
    await expect(page.locator('#miniMapCanvas')).toBeVisible();
    await expect(page.locator('#loopPauseBtn')).toBeVisible();

    // The pool is the same table: the picked row is still picked.
    await expect(rows.nth(1)).toBeVisible();
    await expect(rows.nth(1)).toHaveClass(/selected/);

    // Drag the card's corner: down to its limits, then as far as the map goes.
    const card = async () => (await panel.boundingBox())!;
    const drag = async (dx: number, dy: number): Promise<void> => {
      const handle = (await page.locator('.pool-card-handle').boundingBox())!;
      const [x, y] = [handle.x + 10, handle.y + 10];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y + dy, { steps: 3 });
      await page.mouse.up();
    };
    expect(await card()).toMatchObject({ width: 300, height: 236 });
    await drag(-60, 40);
    expect(await card()).toMatchObject({ width: 360, height: 276 });
    await drag(400, -300);
    expect(await card()).toMatchObject({ width: 230, height: 130 });
    await drag(-900, 580);
    const largest = await card();
    expect(largest.width).toBe(560);
    expect(largest.height).toBeLessThanOrEqual(560);
    await page.setViewportSize({ width: windowWidth, height: 480 });
    const bar = page.locator('.playback-bar');
    await expect
      .poll(async () => {
        const { y, height } = await card();
        return y + height < (await bar.boundingBox())!.y;
      })
      .toBe(true);
    await page.setViewportSize({ width: windowWidth, height: 720 });

    // Everything is back as it was.
    await toggle.click();
    await expect.poll(mapWidth).toBe(before);
    await expect(page.locator('[data-tab="car"]')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.locator('#carHeight')).toBeVisible();
    await expect(page.locator('#cameraCanvas')).toBeVisible();
    await expect(page.locator('.tool-rail')).toBeVisible();
    await expect(page.locator('#poolCount')).toHaveValue('3');
    expect((await panel.boundingBox())!.width).toBe(320);

    // The bar's own Next gen does what the panel's does.
    await toggle.click();
    await expect(generation).toHaveText('0');
    await page.locator('#quickActionBtn').click();
    await page.locator('#loopPauseBtn').click();
    await expect(generation).toHaveText('1');
  });

  test('the mini-map keeps its colours when the Brain tab opens', async ({
    page,
  }) => {
    // Its corner is empty land: transparent over black, never green.
    const corner = (): Promise<number[]> =>
      page.evaluate(() => {
        const canvas = document.getElementById(
          'miniMapCanvas',
        ) as HTMLCanvasElement;
        return [...canvas.getContext('2d')!.getImageData(179, 90, 1, 1).data];
      });
    const before = await corner();
    await press(page, 'showVisualizer');
    await expect(page.locator('#networkCanvas')).toBeVisible();
    await nextDraw(page);
    expect(await corner()).toEqual(before);
  });

  test('save and clear change the stored pool and its three marks', async ({
    page,
  }) => {
    const marks = ['dot-storage', 'dot-pool', 'dot-car-config'];
    const storedCars = (): Promise<number | null> =>
      page.evaluate(() => {
        const pool = localStorage.getItem('bestPool');
        return pool ? (JSON.parse(pool) as unknown[]).length : null;
      });
    for (const id of marks) {
      await expect(page.locator(`#${id}`)).toHaveClass(/\bred\b/);
    }

    await press(page, 'saveBtn', 'training-panel');
    for (const id of marks) {
      await expect(page.locator(`#${id}`)).toHaveClass(/\bgreen\b/);
    }
    expect(await storedCars()).toBe(3);

    // A pool that is a different size from the saved one is marked too.
    await setNumber(page, 'poolCount', 2);
    await expect(page.locator('#dot-pool')).toHaveClass(/\borange\b/);
    await setNumber(page, 'poolCount', 3);
    await expect(page.locator('#dot-pool')).toHaveClass(/\bgreen\b/);

    // A picked pool row is also downloaded.
    await openControl(page, 'poolTableBody');
    await page.locator('#poolTableBody tr').first().click();
    const download = page.waitForEvent('download');
    await press(page, 'saveBtn', 'training-panel');
    expect((await download).suggestedFilename()).toMatch(/\.car$/);

    await press(page, 'discardBtn');
    for (const id of marks) {
      await expect(page.locator(`#${id}`)).toHaveClass(/\bred\b/);
    }
    expect(await storedCars()).toBeNull();
  });

  test('next generation counts up; a changed car runs from generation 0', async ({
    page,
  }) => {
    const generation = page.locator('#stat-gen');
    await expect(generation).toHaveText('0');
    await press(page, 'nextGenBtn');
    await expect(generation).toHaveText('1');
    await press(page, 'nextGenBtn');
    await expect(generation).toHaveText('2');

    await setNumber(page, 'carMaxSpeed', 5);
    await applyCarEdits(page);
    await expect(generation).toHaveText('0');
    expect(
      await readSim(page, (sim) => [
        ...new Set(sim.session.cars.map((c) => c.maxSpeed)),
      ]),
    ).toEqual([5]);

    // An edit is marked as different from the saved car.
    await press(page, 'saveBtn', 'training-panel');
    await expect(page.locator('#dot-car-config')).toHaveClass(/\bgreen\b/);
    await setNumber(page, 'carMaxSpeed', 6);
    await expect(page.locator('#dot-car-config')).toHaveClass(/\borange\b/);
  });

  test('an edited car waits for a restart, and can be undone', async ({
    page,
  }) => {
    const generation = page.locator('#stat-gen');
    const apply = page.locator('#applyCarConfigBtn');
    const undo = page.locator('#undoCarConfigBtn');
    const notice = page.locator('.car-pending');
    const speeds = () =>
      readSim(page, (sim) => [
        ...new Set(sim.session.cars.map((c) => c.maxSpeed)),
      ]);
    const storedSpeed = () =>
      page.evaluate(
        () =>
          (
            JSON.parse(localStorage.getItem('bestPool')!) as {
              maxSpeed: number;
            }[]
          )[0].maxSpeed,
      );
    const [running] = await speeds();
    await press(page, 'nextGenBtn');
    await expect(generation).toHaveText('1');
    await openControl(page, 'carMaxSpeed');
    await expect(apply).toBeDisabled();
    const formBefore = await page.locator('#carConfigSection').boundingBox();

    // The edit runs nothing, and the form stays where it is.
    await setNumber(page, 'carMaxSpeed', 5);
    await expect(notice).toContainText('not running yet');
    await expect(page.locator('[data-tab="car"]')).toHaveClass(/pending/);
    expect(await page.locator('#carConfigSection').boundingBox()).toEqual(
      formBefore,
    );
    await expect(generation).toHaveText('1');
    expect(await speeds()).toEqual([running]);

    // Next generation and Save go on with the running car.
    await press(page, 'nextGenBtn');
    await expect(generation).toHaveText('2');
    expect(await speeds()).toEqual([running]);
    await press(page, 'saveBtn', 'training-panel');
    expect(await storedSpeed()).toBe(running);
    await expect(page.locator('#dot-car-config')).toHaveClass(/\borange\b/);
    await expect(apply).toBeEnabled();

    await undo.click();
    await expect(page.locator('#carMaxSpeed')).toHaveValue(String(running));
    await expect(apply).toBeDisabled();
    await expect(undo).toBeDisabled();
    await expect(page.locator('#dot-car-config')).toHaveClass(/\bgreen\b/);
    await expect(generation).toHaveText('2');

    // The physics model counts as an edit too.
    await press(page, 'carRealisticPhysics');
    await expect(apply).toBeEnabled();
    await press(page, 'carRealisticPhysics');
    await expect(apply).toBeDisabled();

    // The start dialog shows the edits; cancelled they wait, started they run.
    await setNumber(page, 'carMaxSpeed', 4);
    await press(page, 'newTrainingBtn');
    await page.locator('.ti-source[data-source="fresh"]').click();
    await expect(page.locator('#tiCarMaxSpeed')).toHaveValue('4');
    await page.locator('#tiCancelBtn').click();
    await expect(apply).toBeEnabled();
    expect(await speeds()).toEqual([running]);
    await press(page, 'newTrainingBtn');
    await page.locator('.ti-source[data-source="fresh"]').click();
    await page.locator('#tiStartBtn').click();
    await expect(generation).toHaveText('0');
    expect(await speeds()).toEqual([4]);
    await expect(apply).toBeDisabled();
  });

  test('new training asks first, then starts again', async ({ page }) => {
    await press(page, 'nextGenBtn');
    await expect(page.locator('#stat-gen')).toHaveText('1');
    await press(page, 'newTrainingBtn');
    await expect(page.locator('training-init-modal')).toHaveClass(/open/);
    await page.locator('#tiStartBtn').click();
    await expect(page.locator('#stat-gen')).toHaveText('0');
  });
});

test('only the training page offers the camera debug overlay', async ({
  page,
}) => {
  for (const [path, hidden] of [
    ['simulator.html', false],
    ['simulator.html?mode=simple', true],
    ['traffic.html', true],
    ['human-training.html', true],
    ['human-training.html?mode=simple', true],
  ] as const) {
    await page.goto(`/html/${path}`);
    await page.locator('#showCameraDebug').waitFor({ state: 'attached' });
    await expect
      .poll(() => groupIsHidden(page, 'showCameraDebug'), { message: path })
      .toBe(hidden);
  }
});

test('Simple road has no world or borders and shows 3D large', async ({
  page,
}) => {
  await startTraining(page, { simple: true });
  expect(await groupIsHidden(page, 'loadWorldBtn')).toBe(true);
  expect(await groupIsHidden(page, 'borderModeDamage')).toBe(true);
  expect(await groupIsHidden(page, 'trackModeBest')).toBe(false);
  expect(await area(page, 'cameraCanvas')).toBeGreaterThan(
    await area(page, 'gameCanvas'),
  );
  // The heatmap is the only layer.
  await openControl(page, 'worldLayersToolbar');
  await expect(page.locator('#showHeatmapBtn')).toBeVisible();
  await expect(page.locator('#worldLayersToolbar [data-layers]')).toBeHidden();
});

test.describe('Traffic', () => {
  /** The car selected in the list, as numbers. */
  const selectedCar = (
    page: Page,
  ): Promise<{ name: string; angle: number } | null> =>
    page.evaluate(() => {
      const panel = document.querySelector('traffic-panel') as unknown as {
        getSelectedCar(): { name: string; angle: number } | null;
      };
      const car = panel.getSelectedCar();
      return car && { name: car.name, angle: car.angle };
    });

  test.beforeEach(async ({ page }) => {
    await page.goto('/html/traffic.html');
    await runFrames(page, 2);
  });

  test('cars are placed, selected, found and removed', async ({ page }) => {
    const count = page.locator('#trafficCount');
    const rows = page.locator('#trafficCarsList .traffic-car-row');
    await pickCar(page, CAR);
    await press(page, 'loopPauseBtn');
    await expect(count).toHaveText('0 cars');

    // A click on the map places a car and selects it.
    await clickMap(page);
    await expect(count).toHaveText('1 car');
    expect((await selectedCar(page))?.name).toBe('1');

    await setNumber(page, 'trafficSpawnCount', 11);
    await press(page, 'trafficSpawnCustomBtn');
    await expect(count).toHaveText('12 cars');

    await press(page, 'trafficUnselectBtn');
    expect(await selectedCar(page)).toBeNull();
    await openControl(page, 'trafficCarsList');
    const row = (name: string) =>
      rows.filter({
        has: page.locator('.traffic-car-name', {
          hasText: new RegExp(`^${name}$`),
        }),
      });
    await row('5').click();
    expect((await selectedCar(page))?.name).toBe('5');

    // The search filters the list by name: 1, 10, 11 and 12.
    const search = await openControl(page, 'trafficCarSearch');
    await search.fill('1');
    await expect(rows.filter({ visible: true })).toHaveCount(4);
    await search.fill('');
    await expect(rows.filter({ visible: true })).toHaveCount(12);

    await row('5').locator('.traffic-car-remove').click();
    await expect(count).toHaveText('11 cars');
    await expect(row('5')).toHaveCount(0);
    expect(await selectedCar(page)).toBeNull();

    await press(page, 'trafficClearBtn');
    await expect(count).toHaveText('0 cars');
    await expect(rows).toHaveCount(0);
  });

  test('delete crashed removes only the crashed cars', async ({ page }) => {
    await pickCar(page, CAR);
    await setNumber(page, 'trafficSpawnCount', 100);
    await press(page, 'trafficSpawnCustomBtn');
    const rows = page.locator('#trafficCarsList .traffic-car-row');
    const crashed = page.locator('#trafficCarsList .traffic-car-row.crashed');
    await expect.poll(() => crashed.count()).toBeGreaterThan(0);
    await press(page, 'loopPauseBtn');
    // The list follows the cars a few times a second.
    await page.waitForTimeout(500);
    const dead = await crashed.count();
    expect(dead).toBeLessThan(100);

    await press(page, 'trafficDeleteDamagedBtn');
    await expect(rows).toHaveCount(100 - dead);
    await expect(crashed).toHaveCount(0);
  });

  test('R turns a new car around', async ({ page }) => {
    await pickCar(page, CAR);
    await press(page, 'loopPauseBtn');
    await clickMap(page);
    const ahead = (await selectedCar(page))!;

    // The view is on the first car, so this is the same spot.
    await page.keyboard.down('r');
    await clickMap(page);
    await page.keyboard.up('r');
    const around = (await selectedCar(page))!;
    expect(around.name).toBe('2');
    expect(around.angle - ahead.angle).toBeCloseTo(Math.PI);

    await clickMap(page);
    expect((await selectedCar(page))!.angle).toBeCloseTo(ahead.angle);

    // A click on the key keeps it on.
    await press(page, 'keyR');
    await clickMap(page);
    expect((await selectedCar(page))!.angle - ahead.angle).toBeCloseTo(Math.PI);
  });

  test('a new car faces the way of the lane it is put on', async ({ page }) => {
    await pickCar(page, CAR);
    await press(page, 'loopPauseBtn');
    // The view is on the Start marking: in the right lane of a road that goes
    // straight up, so the lane beside it on the left comes down.
    await clickMap(page);
    const up = (await selectedCar(page))!;
    expect(Math.cos(up.angle)).toBeCloseTo(1, 1);

    const zoom = await page.evaluate(
      () =>
        (window as unknown as { __sim: { viewport: { zoom: number } } }).__sim
          .viewport.zoom,
    );
    const map = page.locator('#gameCanvas');
    const { width, height } = (await map.boundingBox())!;
    const LANE_WIDTH = 50;
    await map.click({
      position: { x: width / 2 - LANE_WIDTH / zoom, y: height / 2 },
    });
    const down = (await selectedCar(page))!;
    expect(down.name).toBe('2');
    expect(Math.cos(down.angle - up.angle)).toBeCloseTo(-1);
  });

  test('G turns every light green while it is held', async ({ page }) => {
    // The page keeps its world private: catch the light clock as it ticks.
    await page.evaluate(async () => {
      const path = '/js/world/trafficManager.js';
      const { TrafficManager } = (await import(path)) as {
        TrafficManager: { prototype: { step(): void } };
      };
      const step = TrafficManager.prototype.step;
      TrafficManager.prototype.step = function () {
        (window as unknown as { __traffic: unknown }).__traffic = this;
        step.call(this);
      };
    });
    await pickWorld(page, 'Ashkelon_part.world');
    const lights = (): Promise<string[]> =>
      page.evaluate(() => {
        const traffic = (
          window as unknown as {
            __traffic: { markings: { type: string; state: string }[] };
          }
        ).__traffic;
        return traffic.markings
          .filter((m) => m.type === 'light')
          .map((m) => m.state);
      });
    const allGreen = async (): Promise<boolean> => {
      const states = await lights();
      return states.length > 0 && states.every((s) => s === 'green');
    };
    await expect.poll(async () => (await lights()).length).toBeGreaterThan(1);
    expect(await allGreen()).toBe(false);

    await page.keyboard.down('g');
    await expect.poll(allGreen).toBe(true);
    await page.keyboard.up('g');
    await expect.poll(allGreen).toBe(false);

    await press(page, 'keyG');
    await expect.poll(allGreen).toBe(true);
    await press(page, 'keyG');
    await expect.poll(allGreen).toBe(false);
  });

  test('the switches in the panel and the keys R and G agree', async ({
    page,
  }) => {
    const reverse = page.locator('#trafficReverseSwitch');
    const green = page.locator('#trafficGreenSwitch');
    await pickCar(page, CAR);
    await press(page, 'loopPauseBtn');
    await clickMap(page);
    const ahead = (await selectedCar(page))!;

    await page.keyboard.down('r');
    await expect(reverse).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.up('r');
    await expect(reverse).toHaveAttribute('aria-checked', 'false');

    await press(page, 'trafficReverseSwitch');
    await expect(reverse).toHaveAttribute('aria-checked', 'true');
    await clickMap(page);
    expect((await selectedCar(page))!.angle - ahead.angle).toBeCloseTo(Math.PI);
    await press(page, 'keyR');
    await expect(reverse).toHaveAttribute('aria-checked', 'false');

    await press(page, 'trafficGreenSwitch');
    await expect(green).toHaveAttribute('aria-checked', 'true');
    await press(page, 'keyG');
    await expect(green).toHaveAttribute('aria-checked', 'false');
  });

  test('with the controls hidden, "Add cars" still spawns', async ({
    page,
  }) => {
    const count = page.locator('#trafficCount');
    await pickCar(page, CAR);
    await setNumber(page, 'trafficSpawnCount', 7);
    await expect(page.locator('#trafficSpawnCustomBtn')).toHaveText(
      /Spawn 7 cars/,
    );
    await page.getByRole('button', { name: 'Hide controls' }).click();
    await expect(page.locator('traffic-panel')).toBeHidden();
    await page.getByRole('button', { name: 'Add cars' }).click();
    await page.getByRole('button', { name: 'Show controls' }).click();
    await expect(page.locator('traffic-panel')).toBeVisible();
    await expect(count).toHaveText('7 cars');
  });

  test('the statistics follow the selected car; its brain is in a tab', async ({
    page,
  }) => {
    const speed = page.locator('#trafficSelectedSpeed');
    await pickCar(page, CAR);
    await expect(speed).toHaveText('—');
    await clickMap(page);
    await expect(speed).toHaveText(/km\/h$/);
    await expect(page.locator('#networkCanvas')).toBeHidden();
    await page.locator('[data-tab="brain"]').click();
    await expect.poll(() => area(page, 'networkCanvas')).toBeGreaterThan(0);
    await press(page, 'trafficUnselectBtn');
    await expect(speed).toHaveText('—');
  });
});

test.describe('World editor', () => {
  interface SavedWorld {
    graph: {
      points: unknown[];
      segments: { oneWay?: boolean; separated?: boolean; name?: string }[];
    };
    markings: { type: string }[];
    corridors: { openStart?: boolean; openEnd?: boolean }[];
  }

  /** Save with the button and read what was stored. */
  const save = async (page: Page): Promise<SavedWorld> => {
    const download = page.waitForEvent('download');
    await press(page, 'saveBtn');
    expect((await download).suggestedFilename()).toMatch(/\.world$/);
    return page.evaluate(
      () => JSON.parse(localStorage.getItem('editorWorld')!) as SavedWorld,
    );
  };

  /** Click the map at a distance from its middle. */
  const clickAt = async (
    page: Page,
    x: number,
    y: number,
    button: 'left' | 'right' = 'left',
  ): Promise<void> => {
    const box = (await page.locator('#myCanvas').boundingBox())!;
    await page.locator('#myCanvas').click({
      button,
      position: { x: box.width / 2 + x, y: box.height / 2 + y },
    });
  };

  /** Draw one road from left to right, `y` below the middle of the map. */
  const drawRoad = async (page: Page, y: number): Promise<void> => {
    await clickAt(page, ROAD.from, y);
    await clickAt(page, ROAD.to, y);
    await clickAt(page, ROAD.to, y + 40, 'right');
  };
  const ROAD = { from: -60, to: 300 };

  test.beforeEach(async ({ page }) => {
    await page.goto('/html/world.html');
    await page.locator('#editorToolbar .editor-mode-btn').first().waitFor();
    // An empty map, so that every test knows where its roads are.
    await press(page, 'disposeBtn');
  });

  test('every tool edits the world its own way; clear empties it', async ({
    page,
  }) => {
    await drawRoad(page, 0);
    let world = await save(page);
    expect(world.graph.points).toHaveLength(2);
    expect(world.graph.segments).toHaveLength(1);

    // These go on the middle of the road, the others on a lane.
    const onRoad = ['marking', 'crossing'];
    const markings = [
      'marking',
      'start',
      'target',
      'stop',
      'crossing',
      'yield',
      'parking',
      'light',
    ];
    for (const [i, mode] of markings.entries()) {
      await press(page, `${mode}Btn`);
      await clickAt(page, -30 + i * 40, onRoad.includes(mode) ? 0 : 25);
      world = await save(page);
      expect(
        world.markings.map((m) => m.type),
        mode,
      ).toEqual(markings.slice(0, i + 1));
    }

    await press(page, 'corridorBtn');
    await clickAt(page, ROAD.from, 0);
    await clickAt(page, ROAD.to, 0);
    world = await save(page);
    expect(world.corridors).toHaveLength(1);

    // Inspect edits the road that is clicked.
    await press(page, 'inspectBtn');
    await clickAt(page, 100, 0);
    await (await openControl(page, 'wepName')).fill('Main street');
    world = await save(page);
    expect(world.graph.segments[0].name).toBe('Main street');
    expect(world.graph.points).toHaveLength(2);

    await press(page, 'graphBtn');
    await clickAt(page, 0, 120);
    world = await save(page);
    expect(world.graph.points).toHaveLength(3);

    await press(page, 'disposeBtn');
    world = await save(page);
    expect(world.graph.points).toHaveLength(0);
    expect(world.markings).toHaveLength(0);
    expect(world.corridors).toHaveLength(0);
  });

  test('O and H set the kind of the next road', async ({ page }) => {
    const lastRoad = async (): Promise<{ o: boolean; h: boolean }> => {
      const road = (await save(page)).graph.segments.at(-1)!;
      return { o: !!road.oneWay, h: !!road.separated };
    };
    await drawRoad(page, -120);
    expect(await lastRoad()).toEqual({ o: false, h: false });

    await press(page, 'wepKeyO');
    await drawRoad(page, -60);
    expect(await lastRoad()).toEqual({ o: true, h: false });
    await press(page, 'wepKeyO');
    await press(page, 'wepKeyH');
    await drawRoad(page, 0);
    expect(await lastRoad()).toEqual({ o: false, h: true });
    await press(page, 'wepKeyH');

    // On the keyboard they work while the key is held.
    await page.keyboard.down('o');
    await drawRoad(page, 60);
    await page.keyboard.up('o');
    expect(await lastRoad()).toEqual({ o: true, h: false });
    await page.keyboard.down('h');
    await drawRoad(page, 120);
    await page.keyboard.up('h');
    expect(await lastRoad()).toEqual({ o: false, h: true });
    await drawRoad(page, 180);
    expect(await lastRoad()).toEqual({ o: false, h: false });
  });

  test('T makes the next corridor an open tunnel', async ({ page }) => {
    const drawCorridor = async (): Promise<{ from: boolean; to: boolean }> => {
      await clickAt(page, ROAD.from, 0);
      await clickAt(page, ROAD.to, 0);
      const corridor = (await save(page)).corridors.at(-1)!;
      return { from: !!corridor.openStart, to: !!corridor.openEnd };
    };
    const open = { from: true, to: true };
    const closed = { from: false, to: false };
    await drawRoad(page, 0);
    await press(page, 'corridorBtn');
    expect(await drawCorridor()).toEqual(closed);

    await press(page, 'wepKeyT');
    expect(await drawCorridor()).toEqual(open);
    await press(page, 'wepKeyT');
    expect(await drawCorridor()).toEqual(closed);

    await page.keyboard.down('t');
    expect(await drawCorridor()).toEqual(open);
    await page.keyboard.up('t');
    expect(await drawCorridor()).toEqual(closed);
  });

  test('S and E mark a path and C clears it', async ({ page }) => {
    await drawRoad(page, 0);
    /** Pure red pixels on the map: the path is the only red thing here. */
    const redPixels = (): Promise<number> =>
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
    const pointAt = async (x: number): Promise<void> => {
      const box = (await page.locator('#myCanvas').boundingBox())!;
      await page.locator('#myCanvas').hover({
        position: { x: box.width / 2 + x, y: box.height / 2 },
      });
    };
    expect(await redPixels()).toBe(0);
    await pointAt(ROAD.from);
    await page.keyboard.press('s');
    await pointAt(ROAD.to);
    await page.keyboard.press('e');
    await expect.poll(redPixels).toBeGreaterThan(500);
    await page.keyboard.press('c');
    await expect.poll(redPixels).toBe(0);
  });

  test('G and I switch between drawing and inspecting', async ({ page }) => {
    await page.keyboard.press('i');
    await expect(page.locator('#inspectBtn')).toHaveClass(/active/);
    await clickAt(page, 0, 0);
    expect((await save(page)).graph.points).toHaveLength(0);
    await page.keyboard.press('g');
    await expect(page.locator('#graphBtn')).toHaveClass(/active/);
    await clickAt(page, 0, 0);
    expect((await save(page)).graph.points).toHaveLength(1);
  });

  test('the OpenStreetMap dialog opens and closes', async ({ page }) => {
    const dialog = page.locator('#osmPanel .osm-dialog');
    await expect(dialog).toBeHidden();
    await press(page, 'openOsmPanelBtn');
    await expect(dialog).toBeVisible();
    await page.locator('#closeOsmPanelBtn').click();
    await expect(dialog).toBeHidden();
  });
});

test.describe('Race', () => {
  const counter = (page: Page) => page.locator('#counter');
  const racers = (page: Page) => page.locator('#statistics .stat');
  const playerCrashed = (page: Page): Promise<boolean> =>
    racers(page)
      .filter({ hasText: 'Player' })
      .locator('app-icon[name=skull]')
      .isVisible();
  const view = (page: Page): Promise<{ x: number; y: number }> =>
    readSim(page, ({ viewport }) => ({
      x: viewport.offset.x,
      y: viewport.offset.y,
    }));

  /**
   * Restart and wait until the cars may drive. The page records every value of
   * the countdown from the click on, so a slow poll cannot miss one, and a
   * countdown that is still running must not mix into the new one.
   */
  const restart = async (page: Page): Promise<void> => {
    await counter(page).evaluate((el) => {
      const w = window as unknown as { __countdown: string[] };
      const shown: string[] = [];
      w.__countdown = shown;
      const observer = new MutationObserver(() =>
        shown.push(el.textContent ?? ''),
      );
      document.addEventListener(
        'click',
        function record(e) {
          if (!(e.target as Element).closest('#restartRaceBtn')) return;
          document.removeEventListener('click', record, true);
          observer.observe(el, { childList: true });
        },
        true,
      );
    });
    await press(page, 'restartRaceBtn');
    await expect
      .poll(
        () =>
          page.evaluate(
            () => (window as unknown as { __countdown: string[] }).__countdown,
          ),
        { timeout: 15000 },
      )
      .toEqual(['3', '2', '1', 'GO!', '']);
    await expect(counter(page)).toHaveText('');
  };

  test.beforeEach(({ page }) => page.goto('/html/race.html'));

  test('restart starts again with the picked cars; the view can follow them', async ({
    page,
  }) => {
    await expect(racers(page)).toHaveCount(1);
    await pickCar(page, CAR);
    await restart(page);
    await expect(racers(page)).toHaveCount(2);

    // The player has not moved from the start; the AI car has.
    await press(page, 'trackModeKeys');
    await runFrames(page, 60);
    const start = await view(page);
    await runFrames(page, 10);
    expect(await view(page)).toEqual(start);

    await press(page, 'trackModeBest');
    await expect.poll(() => view(page)).not.toEqual(start);
    const driving = await view(page);
    await expect.poll(() => view(page)).not.toEqual(driving);

    await press(page, 'trackModeNone');
    await runFrames(page, 2);
    const still = await view(page);
    await runFrames(page, 60);
    expect(await view(page)).toEqual(still);

    // Restart puts everyone back on the start.
    await press(page, 'trackModeBest');
    await press(page, 'restartRaceBtn');
    await expect.poll(() => view(page)).toEqual(start);
  });

  test('the border modes decide what a border does to the player', async ({
    page,
  }) => {
    // Three races, each with its three-second countdown.
    test.slow();
    await press(page, 'trackModeKeys');
    const from = await view(page);
    const driven = async (): Promise<number> => {
      const at = await view(page);
      return Math.hypot(at.x - from.x, at.y - from.y);
    };

    /** Hold the accelerator, and steer off the road at the start. */
    const driveOff = async (): Promise<void> => {
      await page.keyboard.down('ArrowUp');
      await page.keyboard.down('ArrowLeft');
      await runFrames(page, 60);
      await page.keyboard.up('ArrowLeft');
    };

    // Damage is the default.
    await restart(page);
    await driveOff();
    await expect.poll(() => playerCrashed(page), { timeout: 30000 }).toBe(true);
    const border = await driven();
    await runFrames(page, 30);
    expect(await driven(), 'a wreck does not move').toBe(border);
    await page.keyboard.up('ArrowUp');

    await press(page, 'borderModeNone');
    await restart(page);
    await driveOff();
    await expect.poll(driven, { timeout: 30000 }).toBeGreaterThan(border + 100);
    expect(await playerCrashed(page), 'no borders').toBe(false);
    await page.keyboard.up('ArrowUp');

    // Collision: the car is thrown back by half its length and drives on.
    await press(page, 'borderModeCollision');
    await restart(page);
    await driveOff();
    await page.waitForFunction(
      () => {
        const w = window as unknown as {
          __last?: { x: number; y: number };
          __sim: { viewport: { offset: { x: number; y: number } } };
        };
        const { x, y } = w.__sim.viewport.offset;
        const last = w.__last ?? { x, y };
        w.__last = { x, y };
        // Its top speed is about 3 px a step, and a step is one frame.
        return Math.hypot(x - last.x, y - last.y) > 25;
      },
      undefined,
      { timeout: 30000 },
    );
    const bumped = await view(page);
    await runFrames(page, 30);
    expect(await view(page), 'drives on').not.toEqual(bumped);
    await page.keyboard.up('ArrowUp');
  });

  test('?mode=phone shows no toolbar', async ({ page }) => {
    await page.goto('/html/race.html?mode=phone');
    await expect(page.locator('#cameraCanvas')).toBeVisible();
    await expect(counter(page)).toHaveText('2');
    await expect(page.locator('world-setup')).toBeHidden();
    await expect(page.locator('layout-toolbar')).toBeHidden();
    await expect(page.locator('#statistics')).toBeHidden();
    await expect(page.locator('#miniMapCanvas')).toBeHidden();
  });
});

test.describe('Human training', () => {
  const trainingFrames = async (page: Page): Promise<number> =>
    Number(
      (await page.locator('#htTrainingFrames').textContent())?.replace(
        /\D/g,
        '',
      ),
    );
  const savedCar = (page: Page): Promise<string | null> =>
    page.evaluate(() => localStorage.getItem('humanTrainedCar'));
  const view = (page: Page): Promise<{ x: number; y: number }> =>
    readSim(page, ({ viewport }) => ({
      x: viewport.offset.x,
      y: viewport.offset.y,
    }));

  test.beforeEach(async ({ page }) => {
    await page.goto('/html/human-training.html');
    await page.locator('#htcStartBtn').click();
    await runFrames(page, 2);
  });

  test('L stops and starts learning from the driver', async ({ page }) => {
    await page.keyboard.down('ArrowUp');
    await expect.poll(() => trainingFrames(page)).toBeGreaterThan(0);

    await page.keyboard.press('l');
    await runFrames(page, 2);
    const learned = await trainingFrames(page);
    await runFrames(page, 60);
    expect(await trainingFrames(page), 'learned while off').toBe(learned);

    await page.keyboard.press('l');
    await page.keyboard.down('ArrowLeft');
    await expect.poll(() => trainingFrames(page)).toBeGreaterThan(learned);
  });

  test('P hands the wheel to the brain and back', async ({ page }) => {
    const banner = page.locator('#htAutopilotBanner');
    await page.keyboard.press('p');
    await expect(banner).toBeVisible();
    await page.keyboard.press('p');
    await expect(banner).toBeHidden();
    // The same two keys can be clicked.
    await press(page, 'keyAutopilot');
    await expect(banner).toBeVisible();
    await press(page, 'keyLearn');
    await expect(page.locator('#htLearningState')).toHaveText('PAUSED');
  });

  test('save, clear and new brain change what is stored', async ({ page }) => {
    // Paused, so that the automatic save does not get in the way.
    await press(page, 'loopPauseBtn');
    await press(page, 'htClear');
    expect(await savedCar(page)).toBeNull();
    await press(page, 'htSave');
    await expect(page.locator('#htStatus')).toHaveText('Brain: saved');
    const first = await savedCar(page);
    expect(first).not.toBeNull();
    await press(page, 'htClear');
    expect(await savedCar(page)).toBeNull();

    await press(page, 'htNewBrain');
    await page.locator('#htcStartBtn').click();
    await expect(page.locator('#htStatus')).toHaveText('Brain: fresh');
    await press(page, 'htSave');
    expect(await savedCar(page)).not.toBeNull();
    expect(await savedCar(page)).not.toBe(first);
  });

  test('restart drive puts the car back at the start', async ({ page }) => {
    const start = await view(page);
    await page.keyboard.down('ArrowUp');
    await runFrames(page, 60);
    await page.keyboard.up('ArrowUp');
    expect(await view(page)).not.toEqual(start);
    await press(page, 'htRestartDrive');
    await expect.poll(() => view(page)).toEqual(start);
  });

  test('the switches in the panel and the keys L and P agree', async ({
    page,
  }) => {
    const learn = page.locator('#htLearnSwitch');
    const autopilot = page.locator('#htAutopilotSwitch');
    const banner = page.locator('#htAutopilotBanner');
    await page.locator('.ht-more summary').click();
    await learn.click();
    await expect(page.locator('#htLearningState')).toHaveText('PAUSED');
    // The keys work right after a click on a switch.
    await page.keyboard.press('l');
    await expect(learn).toHaveAttribute('aria-checked', 'true');

    await autopilot.click();
    await expect(banner).toBeVisible();
    for (const tab of ['brain', 'car', 'learn']) {
      await page.locator(`[data-tab="${tab}"]`).click();
      await expect(banner, tab).toBeVisible();
    }
    await page.keyboard.press('p');
    await expect(autopilot).toHaveAttribute('aria-checked', 'false');
    await expect(banner).toBeHidden();
  });

  test('an edited car waits for "Rebuild the car", and can be undone', async ({
    page,
  }) => {
    const notice = page.locator('.car-pending');
    const start = await view(page);
    await page.keyboard.down('ArrowUp');
    await runFrames(page, 60);
    await page.keyboard.up('ArrowUp');

    const width = await openControl(page, 'carWidth');
    const before = await width.inputValue();
    await setNumber(page, 'carWidth', Number(before) + 5);
    await expect(notice).toContainText('not running yet');
    expect(await view(page)).not.toEqual(start);

    await press(page, 'undoCarConfigBtn');
    await expect(width).toHaveValue(before);
    await expect(notice).not.toContainText('not running yet');

    await page.keyboard.press('p');
    await setNumber(page, 'carWidth', Number(before) + 5);
    await press(page, 'applyCarConfigBtn');
    await expect(notice).not.toContainText('not running yet');
    await expect(width).toHaveValue(String(Number(before) + 5));
    // The new car stands at the start, in the driver's hands.
    await expect(page.locator('#htAutopilotBanner')).toBeHidden();
    await expect.poll(() => view(page)).toEqual(start);
  });

  /** The brain as it is saved now: neurons per layer, and its weights. */
  const savedBrain = async (
    page: Page,
  ): Promise<{ layers: number[]; hiddenLayers: number[]; levels: string }> => {
    await press(page, 'htSave');
    const car = JSON.parse((await savedCar(page))!) as {
      hiddenLayers: number[];
      brain: {
        levels: { outputs: number[]; biases: number[]; weights: number[][] }[];
      };
    };
    const { levels } = car.brain;
    return {
      layers: levels.map((level) => level.outputs.length),
      hiddenLayers: car.hiddenLayers,
      // Not `inputs` / `outputs`: they are this moment's sensor readings, and
      // a car with a saved brain drives.
      levels: JSON.stringify(levels.map((l) => [l.biases, l.weights])),
    };
  };

  test('other hidden layers rebuild the brain, another width keeps it', async ({
    page,
  }) => {
    const before = await savedBrain(page);
    expect(before.layers).toEqual([16, 4]);

    await setNumber(page, 'carWidth', 30);
    await press(page, 'applyCarConfigBtn');
    expect(await savedBrain(page)).toEqual(before);

    const hidden = await openControl(page, 'carHiddenLayers');
    await hidden.fill('8, 5');
    await hidden.blur();
    await press(page, 'applyCarConfigBtn');
    await expect(hidden).toHaveValue('8, 5');
    expect(await savedBrain(page)).toMatchObject({
      layers: [8, 5, 4],
      hiddenLayers: [8, 5],
    });
  });

  test('the start dialog keeps a saved brain unless its layers change', async ({
    page,
  }) => {
    const before = await savedBrain(page);
    const restart = async (layers?: string): Promise<void> => {
      await page.reload();
      if (layers) await page.locator('#htcCarHiddenLayers').fill(layers);
      await page.locator('#htcStartBtn').click();
      await runFrames(page, 2);
    };
    await restart();
    expect(await savedBrain(page)).toEqual(before);
    await restart('7');
    expect((await savedBrain(page)).layers).toEqual([7, 4]);
    // That brain is the saved one now, and comes back whole.
    const after = await savedBrain(page);
    await restart();
    expect(await savedBrain(page)).toEqual(after);
  });

  test('the brain tab shows the network, and its numbers on demand', async ({
    page,
  }) => {
    await expect(page.locator('#networkCanvas')).toBeHidden();
    await page.locator('[data-tab="brain"]').click();
    await expect.poll(() => area(page, 'networkCanvas')).toBeGreaterThan(0);
    await expect(page.locator('#htBrainInspector')).toBeHidden();
    await page.locator('.ht-brain-numbers summary').click();
    await expect(page.locator('#htBrainInspector')).toBeVisible();
    expect(await area(page, 'networkCanvas')).toBeGreaterThan(200 * 200);
  });
});
