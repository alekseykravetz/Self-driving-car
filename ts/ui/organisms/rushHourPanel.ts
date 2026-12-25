import type { PeakShape } from '../../simulation/flow/demand.js';
import type { RunComparison } from '../../simulation/flow/runComparison.js';
import type {
  ExitPlan,
  RushHourCounts,
  RushHourProblem,
  RushHourSettings,
} from '../../simulation/flow/rushHourRun.js';
import { DEFAULT_RUSH_HOUR } from '../../simulation/flow/rushHourRun.js';
import { SPEED_BANDS } from '../../simulation/flow/speedBands.js';
import type { HistoryPoint } from '../../simulation/flow/flowMetrics.js';
import type { JamCause, JamPlace } from '../../simulation/flow/worstPlaces.js';
import { clockText } from '../atoms/clockText.js';
import { requireElement } from '../atoms/dom.js';
import type { IconName } from '../atoms/iconRegistry.js';
import { html, setHtml } from '../atoms/html.js';
import { readNumInput, wireNumInputRows } from '../molecules/numInputRow.js';
import { PanelTabs } from '../molecules/panelTabs.js';
import { TimeChartElement } from '../molecules/timeChart.js';
import type { TimePoint } from '../molecules/timeChart.js';
import {
  lostText,
  settingsText,
  showComparison,
} from './rushHourComparison.js';
import { RushHourExits } from './rushHourExits.js';
import { RUSH_HOUR_PANEL_TEMPLATE } from './rushHourPanelTemplate.js';

/** `ready` = every car is at home; `impossible` = this world has no run. */
export type RushHourState =
  | 'ready'
  | 'running'
  | 'paused'
  | 'finished'
  | 'impossible';

/** What the map is coloured by, besides the cars. */
export type RushHourOverlay = 'none' | 'speed' | 'lost' | 'change';

/** What the user sets in the panel; roads are closed on the map. */
export type MorningSettings = Omit<RushHourSettings, 'closedRoads'>;

/** The kept run and the one on screen; `null` = they are the same run. */
export interface KeptRun {
  settings: RushHourSettings;
  current: RushHourSettings;
  comparison: RunComparison | null;
}

/** What the cars wait for. */
const CAUSE_TEXT: Record<JamCause, string> = {
  light: 'Traffic light',
  ring: 'Entry to a roundabout',
  narrow: 'The road gets narrower',
  merge: 'Two roads become one',
  fork: 'The road forks',
  junction: 'Junction without a light',
  road: 'Busy road',
};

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

/** Seconds since midnight, or `fallback` for a field without a time. */
function readTime(input: HTMLInputElement, fallback: number): number {
  const match = /^(\d\d):(\d\d)/.exec(input.value);
  return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 : fallback;
}

type CarsOnTheRoad = Pick<HistoryPoint, 'time' | 'driving'>;

const countText = (count: number): string => count.toLocaleString('en-US');

/**
 * <rush-hour-panel> — side panel of the Rush Hour page: the city clock and
 * the counters, the settings of the morning, the worst jams, the comparison with
 * a kept run, the meaning of the car colours, the speed of time and the Start /
 * Reset buttons.
 *
 * A view: the simulator owns the run and pushes in what to show; every button
 * only reports through its `set…Listener`.
 */
export class RushHourPanelElement extends HTMLElement {
  #settings: Omit<MorningSettings, 'exitShares'> = {
    areaPerCar: DEFAULT_RUSH_HOUR.areaPerCar,
    windowStart: DEFAULT_RUSH_HOUR.windowStart,
    windowEnd: DEFAULT_RUSH_HOUR.windowEnd,
    windowPeak: DEFAULT_RUSH_HOUR.windowPeak,
    peakShape: DEFAULT_RUSH_HOUR.peakShape,
  };
  #exits!: RushHourExits;
  #tabs!: PanelTabs;
  #onTabChange: ((tab: string) => void) | null = null;
  #onMainAction: (() => void) | null = null;
  #onReset: (() => void) | null = null;
  #onSpeed: ((factor: number) => void) | null = null;
  #onOverlay: ((overlay: RushHourOverlay) => void) | null = null;
  #onPlace: ((index: number) => void) | null = null;
  #onSettings: ((settings: MorningSettings) => void) | null = null;
  #onPickRoad: (() => void) | null = null;
  #onOpenRoad: ((index: number) => void) | null = null;
  #onKeep: (() => void) | null = null;
  #onForget: (() => void) | null = null;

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
    this.#wireChoice('speed', (factor) => this.#onSpeed?.(Number(factor)));
    this.#wireChoice('overlay', (overlay) =>
      this.#onOverlay?.(overlay as RushHourOverlay),
    );
    this.#wireChoice('peak', (shape) => {
      this.#settings.peakShape = shape as PeakShape;
      this.#reportSettings();
    });
    this.#exits = new RushHourExits(this.#find('#rushExits'), () =>
      this.#reportSettings(),
    );
    this.#wireChoice('exits', (mode) => {
      const isKept = mode === 'shares' && this.#exits.shares !== null;
      if (isKept) return;
      // The shares start from what the nearest exits get.
      this.#exits.shares = mode === 'shares' ? this.#exits.sharesNow : null;
      this.#reportSettings();
    });
    this.#find('#rushPickRoad').addEventListener('click', () =>
      this.#onPickRoad?.(),
    );
    this.#find('#rushClosed').addEventListener('click', (e) => {
      const row = (e.target as Element).closest<HTMLElement>('[data-road]');
      if (row) this.#onOpenRoad?.(Number(row.dataset.road));
    });
    this.#find('#rushKeepBtn').addEventListener('click', () =>
      this.#onKeep?.(),
    );
    this.#find('#rushForgetBtn').addEventListener('click', () =>
      this.#onForget?.(),
    );
    this.#find('#rushPlaces').addEventListener('click', (e) => {
      const row = (e.target as Element).closest<HTMLElement>('[data-place]');
      if (row) this.#onPlace?.(Number(row.dataset.place));
    });
    this.setPlaces([], -1);
    this.setClosedRoads([]);
    this.setPickingRoad(false);
    this.setKeptRun(null);

    wireNumInputRows(this);
    this.#showSettings();
    this.querySelectorAll('#rushSettings .ctrl input').forEach((input) =>
      input.addEventListener('change', () => this.#readSettings()),
    );
    this.setState('ready');
  }

  #find<T extends HTMLElement = HTMLElement>(selector: string): T {
    return this.querySelector<T>(selector)!;
  }

  /** The buttons of a `choiceHtml` group. */
  #wireChoice(group: string, onChoose: (id: string) => void): void {
    this.querySelectorAll<HTMLElement>(`.rush-${group}`).forEach((button) =>
      button.addEventListener('click', () => onChoose(button.dataset[group]!)),
    );
  }

  #showChoice(group: string, id: string): void {
    this.querySelectorAll<HTMLElement>(`.rush-${group}`).forEach((button) =>
      button.setAttribute('aria-pressed', String(button.dataset[group] === id)),
    );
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
    const { areaPerCar, windowStart, windowEnd, windowPeak, peakShape } =
      this.#settings;
    const show = (id: string, value: string): void => {
      this.#find<HTMLInputElement>(id).value = value;
    };
    show('#rushAreaPerCar', String(areaPerCar));
    show('#rushWindowStart', clockText(windowStart, false));
    show('#rushWindowEnd', clockText(windowEnd, false));
    show('#rushWindowPeak', clockText(windowPeak, false));
    this.#find<HTMLInputElement>('#rushWindowPeak').disabled =
      peakShape === 'even';
    this.#showChoice('peak', peakShape);
    const hasShares = this.#exits.shares !== null;
    this.#showChoice('exits', hasShares ? 'shares' : 'nearest');
    this.#find('#rushSharesHint').hidden = !hasShares;
  }

  #reportSettings(): void {
    this.#showSettings();
    this.#onSettings?.(this.settings);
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
    const windowEnd = Math.max(
      windowStart + MIN_WINDOW,
      readTime(this.#find('#rushWindowEnd'), before.windowEnd),
    );
    let windowPeak = readTime(this.#find('#rushWindowPeak'), before.windowPeak);
    if (windowPeak === before.windowPeak) {
      // It keeps its place in a window that was moved or stretched.
      const share =
        (before.windowPeak - before.windowStart) /
        (before.windowEnd - before.windowStart);
      const peak = windowStart + share * (windowEnd - windowStart);
      windowPeak = Math.round(peak / 60) * 60;
    }
    this.#settings = {
      ...before,
      areaPerCar: Math.min(Number(area.max), Math.max(Number(area.min), typed)),
      windowStart,
      windowEnd,
      windowPeak: Math.min(windowEnd, Math.max(windowStart, windowPeak)),
    };
    this.#reportSettings();
  }

  /** The settings as the fields show them. */
  get settings(): MorningSettings {
    return { ...this.#settings, exitShares: this.#exits.shares };
  }

  /** Another city has other exits: each car takes the nearest one again. */
  forgetExitShares(): void {
    this.#exits.shares = null;
    this.#showSettings();
  }

  /** In the order of `RushHourSettings.exitShares`. */
  setExits(exits: readonly Pick<ExitPlan, 'name' | 'cars'>[]): void {
    this.#exits.setExits(exits);
  }

  /** The user wants to choose roads on the map, or has finished. */
  setPickRoadListener(listener: () => void): void {
    this.#onPickRoad = listener;
  }

  setPickingRoad(isPicking: boolean): void {
    this.#find('#rushPickRoad').setAttribute('aria-pressed', String(isPicking));
    this.#find('#rushPickLabel').textContent = isPicking
      ? 'Done'
      : 'Close a road';
    this.#find('#rushPickHint').textContent = isPicking
      ? 'Press a road on the map to close it, or a closed one to open it. ' +
        'The two sides of a divided road are closed one by one.'
      : 'Nobody drives through a closed road; who lives there can still leave.';
  }

  /** A closed road was opened again in the list: its index. */
  setOpenRoadListener(listener: (index: number) => void): void {
    this.#onOpenRoad = listener;
  }

  setClosedRoads(names: readonly (string | undefined)[]): void {
    setHtml(
      this.#find('#rushClosed'),
      html`${names.map((name, i) => {
        const road = name ?? 'Road without a name';
        return html`<li>
          <bdi>${road}</bdi>
          <button
            type="button"
            class="btn-sm"
            data-road="${i}"
            aria-label="Open ${road} again"
          >
            Open
          </button>
        </li>`;
      })}`,
    );
  }

  /** The user wants to compare the next runs with this one. */
  setKeepListener(listener: () => void): void {
    this.#onKeep = listener;
  }

  setForgetListener(listener: () => void): void {
    this.#onForget = listener;
  }

  /** @param kept - `null` = no run was kept. */
  setKeptRun(kept: KeptRun | null): void {
    const comparison = kept?.comparison ?? null;
    this.#find('#rushForgetBtn').hidden = kept === null;
    this.#find('#rushCompare').hidden = comparison === null;
    this.#find('#rushCompareSettings').hidden = comparison === null;
    this.querySelector<HTMLButtonElement>('[data-overlay="change"]')!.disabled =
      comparison === null;
    const hint = this.#find('#rushCompareHint');
    hint.hidden = comparison !== null;
    hint.textContent = kept
      ? 'This run is kept. Press Reset, change the settings and start again: ' +
        'both runs will stand here side by side.'
      : 'Keep a run, change something, and see what it did to the city.';
    if (!kept || !comparison) return;
    showComparison(this.#find('#rushCompare'), comparison);
    this.#find('#rushKeptSettings').textContent = settingsText(kept.settings);
    this.#find('#rushThisSettings').textContent = settingsText(kept.current);
  }

  /** The open tab: `morning`, `jams` or `legend`. */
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

  setSettingsListener(listener: (settings: MorningSettings) => void): void {
    this.#onSettings = listener;
  }

  /** The user chose what to colour the map by. */
  setOverlayListener(listener: (overlay: RushHourOverlay) => void): void {
    this.#onOverlay = listener;
  }

  /** A row of the list of worst places was pressed: its index. */
  setPlaceListener(listener: (index: number) => void): void {
    this.#onPlace = listener;
  }

  setOverlay(overlay: RushHourOverlay): void {
    this.#showChoice('overlay', overlay);
    this.#find('#rushChangeLegend').hidden = overlay !== 'change';
  }

  /**
   * @param places - Worst first.
   * @param selected - Index of the one the map shows; -1 = none.
   */
  setPlaces(places: readonly JamPlace[], selected: number): void {
    this.#find('#rushPlacesHint').textContent = places.length
      ? 'Time lost there by all cars. Press one to go there.'
      : 'Nobody has lost much time yet.';
    const list = this.#find('#rushPlaces');
    // The rows stay: a list that is rebuilt every second swallows clicks.
    while (list.childElementCount > places.length) list.lastChild?.remove();
    while (list.childElementCount < places.length) {
      const row = document.createElement('li');
      setHtml(
        row,
        html`<button
          type="button"
          class="rush-place"
          data-place="${list.childElementCount}"
        >
          <span class="rush-place-rank">${list.childElementCount + 1}</span>
          <bdi class="rush-place-name"></bdi>
          <span class="rush-place-lost"></span>
          <span class="rush-place-cause"></span>
        </button>`,
      );
      list.append(row);
    }
    places.forEach((place, i) => {
      const row = list.children[i];
      const show = (part: string, text: string): void => {
        const cell = row.querySelector(`.rush-place-${part}`)!;
        if (cell.textContent !== text) cell.textContent = text;
      };
      const { street, crossStreet, cause, longestQueue, longestQueueAt } =
        place;
      show(
        'name',
        [street ?? (crossStreet ? null : 'Road without a name'), crossStreet]
          .filter((name) => name)
          .join(' / '),
      );
      show('lost', lostText(place.lostSeconds));
      const queue = Math.round(longestQueue / 10) * 10;
      show(
        'cause',
        CAUSE_TEXT[cause] +
          (queue > 0
            ? ` · queue up to ${countText(queue)} m at ${clockText(longestQueueAt, false)}`
            : ''),
      );
      row
        .querySelector('button')!
        .setAttribute('aria-pressed', String(i === selected));
    });
  }

  /**
   * The cars on the road since the start of the run.
   * @param kept - The same of the run it is compared with.
   */
  setHistory(
    history: readonly CarsOnTheRoad[],
    kept: readonly CarsOnTheRoad[] | null = null,
  ): void {
    const { windowStart, windowEnd } = this.#settings;
    const pointsOf = (run: readonly CarsOnTheRoad[]): TimePoint[] =>
      run.map(({ time, driving }) => ({ time, value: driving }));
    requireElement('time-chart', TimeChartElement, this).setPoints(
      pointsOf(history),
      Math.min(windowStart, kept?.[0]?.time ?? windowStart),
      windowEnd,
      kept && { points: pointsOf(kept), name: 'Kept', ownName: 'This run' },
    );
  }

  setSpeed(factor: number): void {
    this.#showChoice('speed', String(factor));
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
    this.#find<HTMLButtonElement>('#rushKeepBtn').disabled = isAtHome;
    this.#find<HTMLFieldSetElement>('#rushSettings').disabled = !isAtHome;
    this.#find('#rushSettingsHint').textContent = isAtHome
      ? 'The same settings always give the same morning.'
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
      `${countText(cars)} cars leave their houses, ` +
      (this.#exits.shares
        ? 'shared out between '
        : 'each for the nearest of ') +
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
