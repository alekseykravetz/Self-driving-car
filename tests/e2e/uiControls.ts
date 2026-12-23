import type { Locator, Page } from '@playwright/test';

/**
 * How the browser tests reach a control of a simulator page.
 *
 * The specs that use this pin what every control DOES. Where a control sits
 * (a toolbar, a menu, a tab) is known only here, so moving controls around
 * changes this file and no assertion.
 */

/**
 * Make the control with this id usable and return it. `host` is the element it
 * lives in, for an id that is on a page twice (`#saveBtn`).
 *
 * Every control is on screen today, except a car parameter in the training
 * panel, whose section starts collapsed.
 */
export async function openControl(
  page: Page,
  id: string,
  host = '',
): Promise<Locator> {
  const control = page.locator(`${host} #${id}`.trim());
  const collapsed = page.locator('#carConfigSection.collapsed', {
    has: page.locator(`#${id}`),
  });
  if ((await collapsed.count()) > 0) {
    await page.locator('#carConfigToggle').click();
  }
  return control;
}

/** Open the control and click it. */
export async function press(page: Page, id: string, host = ''): Promise<void> {
  await (await openControl(page, id, host)).click();
}

/** Type a number into the control and commit it, as leaving the field does. */
export async function setNumber(
  page: Page,
  id: string,
  value: number,
): Promise<void> {
  const input = await openControl(page, id);
  await input.fill(String(value));
  await input.blur();
}

/**
 * Put an edited car parameter into effect. Nothing to do today: a committed
 * edit restarts the training by itself.
 */
export async function applyCarEdits(page: Page): Promise<void> {
  await page.locator('#stat-gen').waitFor();
}

/** Pick a bundled car in the car picker, then close the picker. */
export async function pickCar(page: Page, file: string): Promise<void> {
  await press(page, 'loadCarBtn');
  await page.locator(`#carPickerList input[value="store:${file}"]`).check();
  await press(page, 'loadCarBtn');
}

/** Pick a bundled world in the world picker, then close the picker. */
export async function pickWorld(page: Page, file: string): Promise<void> {
  await press(page, 'loadWorldBtn');
  await page.locator(`#worldPickerList input[value="store:${file}"]`).check();
  await press(page, 'loadWorldBtn');
}

/** The public members of the page's simulator that the specs read. */
export interface SimProbe {
  loopState: { elapsedFrames: number };
  viewport: {
    zoom: number;
    offset: { x: number; y: number };
    reset(): void;
    getMouse(e: MouseEvent): { x: number; y: number };
  };
  miniMap: { getScaler(): number };
  worldLayers: Record<string, boolean>;
  session: {
    cars: {
      type: string;
      x: number;
      y: number;
      damaged: boolean;
      maxSpeed: number;
    }[];
    bestPool: { x: number; y: number }[];
  };
}

/** Read something from `window.__sim`. `read` runs in the page. */
export function readSim<T>(page: Page, read: (sim: SimProbe) => T): Promise<T> {
  return page.evaluate(
    `(${read.toString()})(window.__sim)`,
  ) as unknown as Promise<T>;
}

/** Wait until the simulation has run for `count` more animation frames. */
export async function runFrames(page: Page, count: number): Promise<void> {
  await page.waitForFunction(() => '__sim' in window);
  const from = await readSim(page, (sim) => sim.loopState.elapsedFrames);
  await page.waitForFunction(
    (until) =>
      (window as unknown as { __sim: SimProbe }).__sim.loopState
        .elapsedFrames >= until,
    from + count,
    { timeout: 30000 },
  );
}

/** Wait until what was changed last has been drawn. */
export async function nextDraw(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
}

/** Start a repeatable training run through the start dialog. */
export async function startTraining(
  page: Page,
  options: { simple?: boolean } = {},
): Promise<void> {
  await page.goto(
    `/html/simulator.html?seed=1${options.simple ? '&mode=simple' : ''}`,
  );
  await page.locator('#tiCarCount').fill('60');
  await page.locator('#tiPoolCount').fill('3');
  await page.locator('#tiStartBtn').click();
  await runFrames(page, 5);
}
