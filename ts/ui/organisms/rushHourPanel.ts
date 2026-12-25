import type {
  RushHourCounts,
  RushHourProblem,
  RushHourSettings,
} from '../../simulation/flow/rushHourRun.js';
import { DEFAULT_RUSH_HOUR } from '../../simulation/flow/rushHourRun.js';
import { SPEED_BANDS } from '../../simulation/flow/speedBands.js';
import type { IconName } from '../atoms/iconRegistry.js';
import { html, setHtml } from '../atoms/html.js';
import { readNumInput, wireNumInputRows } from '../molecules/numInputRow.js';
import { PanelTabs } from '../molecules/panelTabs.js';
import { RUSH_HOUR_PANEL_TEMPLATE } from './rushHourPanelTemplate.js';

/** `ready` = every car is at home; `impossible` = this world has no run. */
export type RushHourState =
  | 'ready'
  | 'running'
  | 'paused'
  | 'finished'
  | 'impossible';

/** The main button in each state. */
const MAIN_ACTION: Record<RushHourState, { icon: IconName; label: string }> = {
  ready: { icon: 'play', label: 'Start' },
  running: { icon: 'pause', label: 'Pause' },
  paused: { icon: 'play', label: 'Continue' },
  finished: { icon: 'restart', label: 'Run again' },
  impossible: { icon: 'play', label: 'Start' },
};

/** What the user can do about it. */
export const PROBLEM_TEXT: Record<RushHourProblem, string> = {
  'no-roads': 'This world has no roads. Pick another one at the top left.',
  'no-exits':
    'No way out of this city: no main road leads off the map. Pick a city ' +
    'imported from OpenStreetMap at the top left, for example Ashkelon.',
  'no-cars': 'No building of this world sends a car to a city exit.',
};

/** Shortest departure window (seconds). */
const MIN_WINDOW = 5 * 60;
const LAST_MINUTE = 24 * 3600 - 60;

/** "08:05:09", or "08:05" without the seconds. */
function clockText(time: number, withSeconds = true): string {
  const parts = [time / 3600, (time / 60) % 60, time % 60];
  return parts
    .slice(0, withSeconds ? 3 : 2)
    .map((part) => String(Math.floor(part)).padStart(2, '0'))
    .join(':');
}

/** Seconds since midnight, or `fallback` for a field without a time. */
function readTime(input: HTMLInputElement, fallback: number): number {
  const match = /^(\d\d):(\d\d)/.exec(input.value);
  return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 : fallback;
}

const countText = (count: number): string => count.toLocaleString('en-US');

/**
 * <rush-hour-panel> — side panel of the Rush Hour page: the city clock and
 * the counters, the settings of the morning, the meaning of the car colours,
 * the speed of time and the Start / Reset buttons.
 *
 * A view: the simulator owns the run and pushes in what to show; every button
 * only reports through its `set…Listener`.
 */
export class RushHourPanelElement extends HTMLElement {
  #settings: RushHourSettings = { ...DEFAULT_RUSH_HOUR };
  #tabs!: PanelTabs;
  #onTabChange: ((tab: string) => void) | null = null;
  #onMainAction: (() => void) | null = null;
  #onReset: (() => void) | null = null;
  #onSpeed: ((factor: number) => void) | null = null;
  #onSettings: ((settings: RushHourSettings) => void) | null = null;

  /** Rendered once: a reconnect keeps the DOM, state and listeners. */
  #rendered = false;

  connectedCallback(): void {
    if (this.#rendered) return;
    this.#rendered = true;
    this.id = 'rushHourPanel';
    this.classList.add('side-panel');
    this.innerHTML = RUSH_HOUR_PANEL_TEMPLATE;
    this.#tabs = new PanelTabs(this);
    this.#tabs.setChangeListener((tab) => this.#onTabChange?.(tab));
    this.#renderLegend();

    this.#find('#rushStartBtn').addEventListener('click', () =>
      this.#onMainAction?.(),
    );
    this.#find('#rushResetBtn').addEventListener('click', () =>
      this.#onReset?.(),
    );
    this.querySelectorAll<HTMLElement>('.rush-speed').forEach((button) =>
      button.addEventListener('click', () =>
        this.#onSpeed?.(Number(button.dataset.speed)),
      ),
    );

    wireNumInputRows(this);
    this.#showSettings();
    this.querySelectorAll('#rushSettings input').forEach((input) =>
      input.addEventListener('change', () => this.#readSettings()),
    );
    this.setState('ready');
  }

  #find<T extends HTMLElement = HTMLElement>(selector: string): T {
    return this.querySelector<T>(selector)!;
  }

  #renderLegend(): void {
    const list = this.#find('#rushLegend');
    setHtml(
      list,
      html`${SPEED_BANDS.map(
        ({ label }) => html`<li><span class="rush-swatch"></span>${label}</li>`,
      )}`,
    );
    list
      .querySelectorAll<HTMLElement>('.rush-swatch')
      .forEach((swatch, i) => (swatch.style.background = SPEED_BANDS[i].color));
  }

  #showSettings(): void {
    const { areaPerCar, windowStart, windowEnd } = this.#settings;
    const show = (id: string, value: string): void => {
      this.#find<HTMLInputElement>(id).value = value;
    };
    show('#rushAreaPerCar', String(areaPerCar));
    show('#rushWindowStart', clockText(windowStart, false));
    show('#rushWindowEnd', clockText(windowEnd, false));
  }

  /** Takes the fields over, corrected to what can be simulated. */
  #readSettings(): void {
    const before = this.#settings;
    const area = this.#find<HTMLInputElement>('#rushAreaPerCar');
    const typed = readNumInput(area, before.areaPerCar, true);
    const windowStart = Math.min(
      LAST_MINUTE - MIN_WINDOW,
      readTime(this.#find('#rushWindowStart'), before.windowStart),
    );
    this.#settings = {
      areaPerCar: Math.min(Number(area.max), Math.max(Number(area.min), typed)),
      windowStart,
      windowEnd: Math.max(
        windowStart + MIN_WINDOW,
        readTime(this.#find('#rushWindowEnd'), before.windowEnd),
      ),
    };
    this.#showSettings();
    this.#onSettings?.(this.settings);
  }

  /** The settings as the fields show them. */
  get settings(): RushHourSettings {
    return { ...this.#settings };
  }

  /** The open tab: `morning` or `legend`. */
  get selectedTab(): string {
    return this.#tabs.selected;
  }

  selectTab(tab: string): void {
    this.#tabs.select(tab);
  }

  setTabChangeListener(listener: (tab: string) => void): void {
    this.#onTabChange = listener;
  }

  /** Start, Pause, Continue or Run again was pressed. */
  setMainActionListener(listener: () => void): void {
    this.#onMainAction = listener;
  }

  setResetListener(listener: () => void): void {
    this.#onReset = listener;
  }

  /** The user chose how many times faster than real time the city runs. */
  setSpeedListener(listener: (factor: number) => void): void {
    this.#onSpeed = listener;
  }

  setSettingsListener(listener: (settings: RushHourSettings) => void): void {
    this.#onSettings = listener;
  }

  setSpeed(factor: number): void {
    this.querySelectorAll<HTMLElement>('.rush-speed').forEach((button) =>
      button.setAttribute(
        'aria-pressed',
        String(Number(button.dataset.speed) === factor),
      ),
    );
  }

  /** The settings belong to a run, so they are locked until it is reset. */
  setState(state: RushHourState): void {
    const { icon, label } = MAIN_ACTION[state];
    const start = this.#find<HTMLButtonElement>('#rushStartBtn');
    start.disabled = state === 'impossible';
    start.querySelector('app-icon')?.setAttribute('name', icon);
    this.#find('#rushStartLabel').textContent = label;
    const isAtHome = state === 'ready' || state === 'impossible';
    this.#find<HTMLButtonElement>('#rushResetBtn').disabled = isAtHome;
    this.#find<HTMLFieldSetElement>('#rushSettings').disabled = !isAtHome;
    this.#find('#rushSettingsHint').textContent = isAtHome
      ? 'Most cars leave a third of the way through.'
      : 'Press Reset to change these.';
  }

  /** What is about to happen, or why nothing can. */
  setPlan(
    cars: number,
    exits: number,
    buildingsLeftOut: number,
    problem: RushHourProblem | null,
  ): void {
    const plan = this.#find('#rushPlan');
    plan.classList.toggle('rush-plan--problem', problem !== null);
    if (problem) {
      plan.textContent = PROBLEM_TEXT[problem];
      return;
    }
    const leftOut =
      buildingsLeftOut > 0
        ? ` ${countText(buildingsLeftOut)} buildings have no road out and send none.`
        : '';
    plan.textContent =
      `${countText(cars)} cars leave their houses, each for the nearest of ` +
      `${exits} city exit${exits === 1 ? '' : 's'}.${leftOut}`;
  }

  setCounts({ time, driving, waiting, arrived, freed }: RushHourCounts): void {
    const show = (id: string, text: string): void => {
      const cell = this.#find(id);
      if (cell.textContent !== text) cell.textContent = text;
    };
    show('#rushClock', clockText(time));
    show('#rushDriving', countText(driving));
    show('#rushWaiting', countText(waiting));
    show('#rushArrived', countText(arrived));
    // Silent as long as the junction rules work.
    this.#find('#rushFreed').hidden = freed === 0;
    show(
      '#rushFreed',
      `Cars locked in at a junction and let go: ${countText(freed)}. ` +
        'This is an error of the simulation, not a jam.',
    );
  }
}

customElements.define('rush-hour-panel', RushHourPanelElement);
