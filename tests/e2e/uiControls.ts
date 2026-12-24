import type { Locator, Page } from '@playwright/test';

/**
 * How the browser tests reach a control of a simulator page.
 *
 * The specs that use this pin what every control DOES. Where a control sits
 * (a toolbar, a menu, a tab) is known only here, so moving controls around
 * changes this file and no assertion.
 */

/** Ids whose value is now set through another control. */
const MOVED: Record<string, string> = {
  renderInterval: 'settingRenderInterval',
  idleRange: 'settingIdleRange',
  wepKeyO: 'wepOneWay',
  wepKeyH: 'wepSeparated',
};

/** Toggle of the world editor, now an option of the active tool. */
const TOOL_OPTIONS: Record<string, string> = {
  wepKeyT: 'keyT',
};

/**
 * Make the control with this id usable and return it. `host` is the element it
 * lives in, for an id that is on a page twice (`#saveBtn`).
 *
 * A control of a tool menu needs its menu open, one in a tab of the side panel
 * its tab, and a car parameter elsewhere its section, which starts collapsed.
 */
export async function openControl(
  page: Page,
  id: string,
  host = '',
): Promise<Locator> {
  const target = MOVED[id] ?? id;
  const control = page.locator(`${host} #${target}`.trim());
  if (target === 'openOsmPanelBtn') {
    await page.locator('#loadWorldBtn').click();
    return control;
  }
  const menu = await control
    .first()
    .evaluate(
      (el) => el.closest<HTMLElement>('.tool-menu[hidden]')?.dataset.menu,
    );
  if (menu) await page.locator(`.rail-btn[data-menu="${menu}"]`).click();
  const tab = await control
    .first()
    .evaluate(
      (el) =>
        el.closest<HTMLElement>('[data-tab-panel][hidden]')?.dataset.tabPanel,
    );
  if (tab) await page.locator(`[data-tab="${tab}"]`).click();
  const collapsed = page.locator('#carConfigSection.collapsed', {
    has: page.locator(`#${id}`),
  });
  if ((await collapsed.count()) > 0) {
    await page.locator('#carConfigToggle').click();
  }
  return control;
}

/** Close the open tool menu, so that it does not cover the map. */
async function closeMenu(page: Page): Promise<void> {
  const close = page.locator('.tool-menu:not([hidden]) .tool-menu-close');
  if ((await close.count()) > 0) await close.click();
}

/**
 * Where the side panel has a Brain tab, that tab is what shows the network:
 * open it, or go back to the first tab. False on the other pages.
 */
async function toggleBrainTab(page: Page): Promise<boolean> {
  const brain = page.locator('[data-tab="brain"]');
  if ((await brain.count()) === 0) return false;
  const open = (await brain.getAttribute('aria-selected')) === 'true';
  await (open ? page.locator('[data-tab]').first() : brain).click();
  return true;
}

/** Open the control, click it and put its menu away. */
export async function press(page: Page, id: string, host = ''): Promise<void> {
  if (id in TOOL_OPTIONS) {
    await page.locator(`[data-option="${TOOL_OPTIONS[id]}"]`).click();
    return;
  }
  if (id === 'showVisualizer' && (await toggleBrainTab(page))) return;
  await (await openControl(page, id, host)).click();
  await closeMenu(page);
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
  await closeMenu(page);
}

/** Put the edited car parameters into effect: the training starts again. */
export async function applyCarEdits(page: Page): Promise<void> {
  await press(page, 'applyCarConfigBtn');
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
  options: { simple?: boolean; seed?: number } = {},
): Promise<void> {
  await page.goto(
    `/html/simulator.html?seed=${options.seed ?? 1}${options.simple ? '&mode=simple' : ''}`,
  );
  await page.locator('#tiCarCount').fill('60');
  await page.locator('#tiPoolCount').fill('3');
  await page.locator('#tiStartBtn').click();
  await runFrames(page, 5);
}
