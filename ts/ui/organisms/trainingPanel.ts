import { TRAINING_PANEL_TEMPLATE } from './trainingPanelTemplate.js';
import type { CarInfo } from '../../car/car.js';
import type {
  TrainingPoolRow,
  TrainingSettings,
} from '../../simulation/genetics/trainingSession.js';
import {
  formatMetersFromWorldPixels,
  formatKmhFromPxPerFrame,
} from '../../math/worldUnits.js';
import { CarConfigPanel } from '../molecules/carConfigPanel.js';
import { fillSlots, takeChildren } from '../atoms/slots.js';
import { readNumInput } from '../molecules/numInputRow.js';
import { PanelTabs } from '../molecules/panelTabs.js';
import { ResizableCard, type CardSizes } from '../molecules/resizableCard.js';
import { PoolTable } from './poolTable.js';

const POOL_CARD_SIZES: CardSizes = {
  start: { width: 300, height: 236 },
  large: { width: 420, height: 420 },
  min: { width: 230, height: 130 },
  max: { width: 560, height: 560 },
};

/** The numbers of the Statistics section. */
export interface TrainingStatsView {
  iteration: number;
  alive: number;
  dead: number;
  frozen: number;
  /** World pixels. */
  maxDistance: number;
  /** Pixels per frame; the sign is ignored. */
  bestSpeed: number;
}

/** What the pool table and the three status dots show. */
export interface TrainingPoolView {
  rows: TrainingPoolRow[];
  /** The pool in browser storage, or `null` when nothing is saved. */
  storedPool: CarInfo[] | null;
  poolSize: number;
  carConfig: CarInfo;
}

/**
 * The training side panel. A view: it shows the stats and pool it is given,
 * holds the training-parameter and car-config inputs, and reports clicks and
 * edits through listeners. The population and the genetic step live in
 * `TrainingSession` (`ts/simulation/genetics/trainingSession.ts`).
 *
 * The page may give it a canvas with `data-slot="brain"`, shown in the Brain
 * tab.
 */
export class TrainingPanelElement extends HTMLElement {
  #carConfigPanel!: CarConfigPanel;
  #poolTable!: PoolTable;
  #tabs!: PanelTabs;
  #poolCard: ResizableCard | null = null;

  // Cached values to avoid unnecessary DOM writes per frame.
  #cachedIteration: number = -1;
  #cachedAlive: number = -1;
  #cachedDead: number = -1;
  #cachedFrozen: number = -1;
  #cachedMaxDist: number = -1;
  #cachedBestSpeed: number = -1;

  #nextGenerationListener: () => void = () => {};
  #newTrainingListener: () => void = () => {};
  #saveListener: () => void = () => {};
  #discardListener: () => void = () => {};
  #idleToggleListener: () => void = () => {};
  #tabChangeListener: (tab: string) => void = () => {};
  #settingsChangeListener: (settings: TrainingSettings) => void = () => {};
  #carConfigChangeListener: (carConfig: CarInfo) => void = () => {};
  #carConfigApplyListener: () => void = () => {};
  #carConfigUndoListener: () => void = () => {};

  // DOM Elements
  #carCountInput: HTMLInputElement | null = null;
  #thresholdInput: HTMLInputElement | null = null;
  #poolCountInput: HTMLInputElement | null = null;
  #idleRangeInput: HTMLInputElement | null = null;

  #statGenEl: HTMLElement | null = null;
  #statAliveEl: HTMLElement | null = null;
  #statDeadEl: HTMLElement | null = null;
  #statFrozenEl: HTMLElement | null = null;
  #statFrozenRow: HTMLElement | null = null;
  #statDistEl: HTMLElement | null = null;
  #statSpeedEl: HTMLElement | null = null;

  // Idle range wrapper
  #idleRangeWrap: HTMLElement | null = null;

  /** Rendered once: a reconnect keeps the DOM, state and listeners. */
  #rendered = false;

  connectedCallback(): void {
    if (this.#rendered) return;
    this.#rendered = true;
    this.id = 'trainingManagerPanel';
    const children = takeChildren(this);
    this.innerHTML = TrainingPanelElement.template;
    fillSlots(this, children);
    this.#initDOMElements();
    this.#addEventListeners();
  }

  // ── Listeners (outward) ──────────────────────────────

  setNextGenerationListener(listener: () => void): void {
    this.#nextGenerationListener = listener;
  }

  setNewTrainingListener(listener: () => void): void {
    this.#newTrainingListener = listener;
  }

  setSaveListener(listener: () => void): void {
    this.#saveListener = listener;
  }

  setDiscardListener(listener: () => void): void {
    this.#discardListener = listener;
  }

  /** The Idle stats row was clicked. */
  setIdleToggleListener(listener: () => void): void {
    this.#idleToggleListener = listener;
  }

  /** The user opened another tab: `train`, `brain` or `car`. */
  setTabChangeListener(listener: (tab: string) => void): void {
    this.#tabChangeListener = listener;
  }

  /** A training parameter was typed or stepped; gets the four current values. */
  setSettingsChangeListener(
    listener: (settings: TrainingSettings) => void,
  ): void {
    this.#settingsChangeListener = listener;
  }

  /** A car parameter was committed; gets the whole car config. */
  setCarConfigChangeListener(listener: (carConfig: CarInfo) => void): void {
    this.#carConfigChangeListener = listener;
  }

  /** The user wants the edited car to run: the run starts again. */
  setCarConfigApplyListener(listener: () => void): void {
    this.#carConfigApplyListener = listener;
  }

  /** The user drops the edits: put the running car back into the form. */
  setCarConfigUndoListener(listener: () => void): void {
    this.#carConfigUndoListener = listener;
  }

  // ── Initialization ───────────────────────────────────

  #initDOMElements(): void {
    this.#carCountInput = this.querySelector('#carCount');
    this.#thresholdInput = this.querySelector('#threshold');
    this.#poolCountInput = this.querySelector('#poolCount');
    this.#idleRangeInput = this.querySelector('#idleRange');

    this.#statGenEl = this.querySelector('#stat-gen');
    this.#statAliveEl = this.querySelector('#stat-alive');
    this.#statDeadEl = this.querySelector('#stat-dead');
    this.#statFrozenEl = this.querySelector('#stat-frozen');
    this.#statFrozenRow = this.querySelector('#stat-frozen-row');
    this.#statDistEl = this.querySelector('#stat-dist');
    this.#statSpeedEl = this.querySelector('#stat-speed');

    // Idle range wrapper
    this.#idleRangeWrap = this.querySelector('#idleRangeWrap');

    this.#carConfigPanel = new CarConfigPanel(this, () =>
      this.#carConfigChangeListener(this.getCarSettings()),
    );
    this.#poolTable = new PoolTable(this);
    this.#tabs = new PanelTabs(this);
    this.#tabs.setChangeListener((tab) => this.#tabChangeListener(tab));
    const handle = this.querySelector<HTMLElement>('.pool-card-handle');
    const sizeButton = this.querySelector<HTMLElement>('#poolCardSizeBtn');
    if (handle && sizeButton) {
      this.#poolCard = new ResizableCard(
        this,
        handle,
        sizeButton,
        POOL_CARD_SIZES,
      );
    }

    // Idle is off until told otherwise: dim the row + hide the range.
    this.setIdleEnabled(false);
    this.setCarConfigPending(false);
  }

  #addEventListeners(): void {
    this.querySelector('#nextGenBtn')?.addEventListener('click', () =>
      this.#nextGenerationListener(),
    );
    this.querySelector('#newTrainingBtn')?.addEventListener('click', () =>
      this.#newTrainingListener(),
    );
    this.querySelector('#saveBtn')?.addEventListener('click', () =>
      this.#saveListener(),
    );
    this.querySelector('#discardBtn')?.addEventListener('click', () =>
      this.#discardListener(),
    );

    this.querySelector('#applyCarConfigBtn')?.addEventListener('click', () =>
      this.#carConfigApplyListener(),
    );
    this.querySelector('#undoCarConfigBtn')?.addEventListener('click', () =>
      this.#carConfigUndoListener(),
    );

    // Toggle idle (freeze far cars) by clicking the idle stats row
    this.#statFrozenRow?.addEventListener('click', () =>
      this.#idleToggleListener(),
    );

    // Typing fires `input`, the +/- buttons and a committed edit fire `change`.
    const reportSettings = () =>
      this.#settingsChangeListener(this.getSettings());
    for (const input of [
      this.#carCountInput,
      this.#thresholdInput,
      this.#poolCountInput,
      this.#idleRangeInput,
    ]) {
      input?.addEventListener('input', reportSettings);
      input?.addEventListener('change', reportSettings);
    }

    // Numeric +/- buttons for training params. Car-config buttons are owned
    // and wired separately by CarConfigPanel (scoped to #carConfigSection).
    this.querySelectorAll<HTMLButtonElement>('.num-btn').forEach((btn) => {
      if (btn.closest('#carConfigSection')) return;
      btn.addEventListener('click', () => {
        const targetId = btn.dataset.target;
        if (!targetId) return;
        const input = this.querySelector<HTMLInputElement>(`#${targetId}`);
        if (!input) return;
        const step = parseFloat(input.dataset.step ?? '') || 1;
        const min = parseFloat(input.min);
        const max = parseFloat(input.max);
        let val = parseFloat(input.value) || 0;
        if (btn.classList.contains('num-btn-inc')) {
          val += step;
        } else {
          val -= step;
        }
        if (!isNaN(min)) val = Math.max(min, val);
        if (!isNaN(max)) val = Math.min(max, val);
        input.value = String(parseFloat(val.toFixed(4)));
        input.dispatchEvent(new Event('change'));
      });
    });
  }

  // ── Settings (the inputs this panel holds) ───────────

  public getSettings(): TrainingSettings {
    return {
      carCount: readNumInput(this.#carCountInput, 100, true),
      poolSize: readNumInput(this.#poolCountInput, 5, true),
      mutationRate: readNumInput(this.#thresholdInput, 0.1),
      idleRange: readNumInput(this.#idleRangeInput, 1000, true),
    };
  }

  /**
   * Write training param inputs (cars / mutation / pool / idle range); a key
   * left out keeps its input. Does not call the settings-change listener.
   */
  setTrainingParams(params: Partial<TrainingSettings>): void {
    if (this.#carCountInput && params.carCount !== undefined)
      this.#carCountInput.value = String(params.carCount);
    if (this.#poolCountInput && params.poolSize !== undefined)
      this.#poolCountInput.value = String(params.poolSize);
    if (this.#thresholdInput && params.mutationRate !== undefined)
      this.#thresholdInput.value = String(params.mutationRate);
    if (this.#idleRangeInput && params.idleRange !== undefined)
      this.#idleRangeInput.value = String(params.idleRange);
  }

  public getCarSettings(): CarInfo {
    return this.#carConfigPanel.getCarSettings();
  }

  /** Write the car-config form. Does not call the car-config listener. */
  public setCarSettings(info: CarInfo): void {
    this.#carConfigPanel.setCarSettings(info);
  }

  /** Whether the form shows another car than the one that is running. */
  setCarConfigPending(pending: boolean): void {
    const text = this.querySelector('#carPendingText');
    if (text) {
      text.textContent = pending
        ? 'Your changes are not running yet.'
        : 'A change here needs a restart to run.';
    }
    this.querySelectorAll<HTMLButtonElement>(
      '.car-pending-actions button',
    ).forEach((button) => (button.disabled = !pending));
    const tab = this.querySelector('[data-tab="car"]');
    tab?.classList.toggle('pending', pending);
    tab?.setAttribute(
      'aria-label',
      pending ? 'Car, changes not running yet' : 'Car',
    );
  }

  // ── Rendering (data in) ──────────────────────────────

  /** The open tab: `train`, `brain` or `car`. */
  get selectedTab(): string {
    return this.#tabs.selected;
  }

  /**
   * Turn the panel into a card over the map that shows the pool alone, or back.
   * It is the same table, so the rows, the picked ones and the open tab stay;
   * the stylesheet hides the rest (`.pool-card`).
   */
  setPoolFloating(floating: boolean): void {
    this.classList.toggle('pool-card', floating);
    this.#poolCard?.setOpen(floating);
  }

  /** Dim the idle cell (it then reads "Off") and hide the range input. */
  setIdleEnabled(enabled: boolean): void {
    this.#statFrozenRow?.classList.toggle('disabled', !enabled);
    this.#statFrozenRow?.setAttribute('aria-pressed', String(enabled));
    if (this.#idleRangeWrap) {
      this.#idleRangeWrap.style.display = enabled ? '' : 'none';
    }
  }

  /** Show the statistics; a value that did not change is not written. */
  renderStats(stats: TrainingStatsView): void {
    if (this.#statGenEl && this.#cachedIteration !== stats.iteration) {
      this.#statGenEl.textContent = String(stats.iteration);
      this.#cachedIteration = stats.iteration;
    }
    if (this.#statAliveEl && this.#cachedAlive !== stats.alive) {
      this.#statAliveEl.textContent = String(stats.alive);
      this.#cachedAlive = stats.alive;
    }
    if (this.#statDeadEl && this.#cachedDead !== stats.dead) {
      this.#statDeadEl.textContent = String(stats.dead);
      this.#cachedDead = stats.dead;
    }
    if (this.#statFrozenEl && this.#cachedFrozen !== stats.frozen) {
      this.#statFrozenEl.textContent = String(stats.frozen);
      this.#cachedFrozen = stats.frozen;
    }
    if (this.#statDistEl && this.#cachedMaxDist !== stats.maxDistance) {
      this.#statDistEl.textContent = formatMetersFromWorldPixels(
        stats.maxDistance,
      );
      this.#cachedMaxDist = stats.maxDistance;
    }
    if (this.#statSpeedEl && this.#cachedBestSpeed !== stats.bestSpeed) {
      this.#statSpeedEl.textContent = formatKmhFromPxPerFrame(
        Math.abs(stats.bestSpeed),
      );
      this.#cachedBestSpeed = stats.bestSpeed;
    }
  }

  /** Show the pool table and the storage / pool / car-config status dots. */
  renderPool(view: TrainingPoolView): void {
    this.#poolTable.updateTable(view.rows);
    this.#poolTable.updateStatusDots(
      view.storedPool,
      { poolSize: view.poolSize },
      view.carConfig,
    );
  }

  /** The pool rows the user picked for download. */
  get selectedPoolIndices(): ReadonlySet<number> {
    return this.#poolTable.selectedIndices;
  }

  clearPoolSelection(): void {
    this.#poolTable.clearSelection();
  }

  static readonly template = TRAINING_PANEL_TEMPLATE;
}

customElements.define('training-panel', TrainingPanelElement);
