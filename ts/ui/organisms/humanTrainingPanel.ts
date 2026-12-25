import { HUMAN_TRAINING_PANEL_TEMPLATE } from './humanTrainingPanelTemplate.js';
import type { CarInfo } from '../../car/car.js';
import { CarConfigPanel } from '../molecules/carConfigPanel.js';
import { PanelTabs } from '../molecules/panelTabs.js';
import { CarPendingNotice, PanelSwitch } from '../molecules/sidePanelParts.js';
import { fillSlots, takeChildren } from '../atoms/slots.js';
import type { SafeHtml } from '../atoms/html.js';
import { html, setHtml } from '../atoms/html.js';

/** One network layer as plain numbers, for the brain inspector. */
export interface BrainLayerInfo {
  inputCount: number;
  outputCount: number;
  biases: number[];
  weights: number[][];
}

/** What the Learn tab shows of the lesson. */
export interface TeachingView {
  step: 'show' | 'drive' | 'correct';
  /** How much of the showing is done, 0 to 1. */
  shown: number;
  /** Seconds the car has driven without a crash or a correction. */
  soloSeconds: number;
  bestSoloSeconds: number;
  hint: string;
}

/**
 * <human-training-panel> — the side panel of the human-training page:
 * statistics, the tabs Learn, Brain and Car, and fixed actions. A view: the
 * simulator feeds it and hears of clicks and edits through listeners. The page
 * may give it a canvas with `data-slot="brain"`, shown in the Brain tab.
 */
export class HumanTrainingPanelElement extends HTMLElement {
  #htMode: HTMLElement | null = null;
  #htAutopilotBanner: HTMLElement | null = null;
  #htAccuracyPct: HTMLElement | null = null;
  #htKeyEls: HTMLElement[] = [];
  #htLearningRate: HTMLInputElement | null = null;
  #htLearningRateVal: HTMLElement | null = null;
  #htStatus: HTMLElement | null = null;
  #htStorageDot: HTMLElement | null = null;
  #htStorageText: HTMLElement | null = null;
  #htStorageTabDot: HTMLElement | null = null;
  #htSpeed: HTMLElement | null = null;
  #htLearningState: HTMLElement | null = null;
  #htWeightIndicator: HTMLElement | null = null;
  #htTrainingFrames: HTMLElement | null = null;
  #htBrainInspector: HTMLElement | null = null;
  #htKeyForwardPct: HTMLElement | null = null;
  #htKeyLeftPct: HTMLElement | null = null;
  #htKeyRightPct: HTMLElement | null = null;
  #htKeyReversePct: HTMLElement | null = null;
  #carConfigPanel: CarConfigPanel | null = null;
  #tabs!: PanelTabs;
  #learnSwitch!: PanelSwitch;
  #autopilotSwitch!: PanelSwitch;
  #carPending!: CarPendingNotice;

  #onLearningRateChange: ((v: number) => void) | null = null;
  #onSave: (() => void) | null = null;
  #onClear: (() => void) | null = null;
  #onDownload: (() => void) | null = null;
  #onNewBrain: (() => void) | null = null;
  #onRestartDrive: (() => void) | null = null;
  #onCarParamsChanged: (() => void) | null = null;
  #onCarConfigApply: (() => void) | null = null;
  #onCarConfigUndo: (() => void) | null = null;
  #onLearning: ((on: boolean) => void) | null = null;
  #onAutopilot: ((on: boolean) => void) | null = null;
  #onTabChange: ((tab: string) => void) | null = null;

  /** Called every frame: a state that did not change is not written. */
  #shownSaved: boolean | null = null;
  #shownTeaching = '';
  #autopilotActive = false;

  /** Rendered once: a reconnect keeps the DOM, state and listeners. */
  #rendered = false;

  connectedCallback(): void {
    if (this.#rendered) return;
    this.#rendered = true;
    const children = takeChildren(this);
    this.innerHTML = HUMAN_TRAINING_PANEL_TEMPLATE;
    fillSlots(this, children);
    this.#tabs = new PanelTabs(this);
    this.#tabs.setChangeListener((tab) => this.#onTabChange?.(tab));
    this.#learnSwitch = new PanelSwitch(this, 'htLearnSwitch', (on) =>
      this.#onLearning?.(on),
    );
    this.#learnSwitch.set(true);
    this.#autopilotSwitch = new PanelSwitch(this, 'htAutopilotSwitch', (on) =>
      this.#onAutopilot?.(on),
    );
    this.#carPending = new CarPendingNotice(
      this,
      'A change here runs when you rebuild the car.',
      () => this.#onCarConfigApply?.(),
      () => this.#onCarConfigUndo?.(),
    );
    this.setCarConfigPending(false);
    this.setTeaching({
      step: 'show',
      shown: 0,
      soloSeconds: 0,
      bestSoloSeconds: 0,
      hint: '',
    });
    this.#htMode = this.querySelector('#htMode');
    this.#htStorageDot = this.querySelector('#htStorageDot');
    this.#htStorageText = this.querySelector('#htStorageText');
    this.#htStorageTabDot = this.querySelector('[data-dot-copy="storage"]');
    this.#carConfigPanel = new CarConfigPanel(this, () =>
      this.#onCarParamsChanged?.(),
    );
    this.#htAutopilotBanner = this.querySelector('#htAutopilotBanner');
    this.#htAccuracyPct = this.querySelector('#htAccuracyPct');
    document
      .querySelectorAll<HTMLElement>('.ht-key')
      .forEach((el) => this.#htKeyEls.push(el));
    this.#htLearningRate = this.querySelector('#htLearningRate');
    this.#htLearningRateVal = this.querySelector('#htLearningRateVal');
    this.#htStatus = this.querySelector('#htStatus');
    this.#htSpeed = this.querySelector('#htSpeed');
    this.#htLearningState = this.querySelector('#htLearningState');
    this.#htWeightIndicator = this.querySelector('#htWeightIndicator');
    this.#htTrainingFrames = this.querySelector('#htTrainingFrames');
    this.#htBrainInspector = this.querySelector('#htBrainInspector');
    this.#htKeyForwardPct = this.querySelector('#htKeyForwardPct');
    this.#htKeyLeftPct = this.querySelector('#htKeyLeftPct');
    this.#htKeyRightPct = this.querySelector('#htKeyRightPct');
    this.#htKeyReversePct = this.querySelector('#htKeyReversePct');

    this.#htLearningRate?.addEventListener('input', () => {
      const v = parseFloat(this.#htLearningRate!.value);
      if (this.#htLearningRateVal)
        this.#htLearningRateVal.textContent = v.toFixed(2);
      this.#onLearningRateChange?.(v);
    });
    this.querySelector('#htHandOver')?.addEventListener('click', () =>
      this.#onAutopilot?.(!this.#autopilotActive),
    );
    this.querySelector('#htSave')?.addEventListener('click', () =>
      this.#onSave?.(),
    );
    this.querySelector('#htClear')?.addEventListener('click', () =>
      this.#onClear?.(),
    );
    this.querySelector('#htDownload')?.addEventListener('click', () =>
      this.#onDownload?.(),
    );
    this.querySelector('#htNewBrain')?.addEventListener('click', () =>
      this.#onNewBrain?.(),
    );
    this.querySelector('#htRestartDrive')?.addEventListener('click', () =>
      this.#onRestartDrive?.(),
    );
  }

  /** Read the current car/sensor settings from the inline Car Config section. */
  getCarSettings(): CarInfo | null {
    return this.#carConfigPanel?.getCarSettings() ?? null;
  }

  /** Write car/sensor settings into the inline Car Config section. */
  setCarSettings(info: CarInfo): void {
    this.#carConfigPanel?.setCarSettings(info);
  }

  /** Green dot = brain matches localStorage; orange = unsaved changes. */
  setSaveState(saved: boolean): void {
    if (saved === this.#shownSaved) return;
    this.#shownSaved = saved;
    for (const dot of [this.#htStorageDot, this.#htStorageTabDot]) {
      dot?.classList.toggle('green', saved);
      dot?.classList.toggle('orange', !saved);
    }
    if (this.#htStorageText) {
      this.#htStorageText.textContent = saved ? 'Saved' : 'Not saved yet';
    }
  }

  setMode(mode: 'simple' | 'world'): void {
    if (this.#htMode)
      this.#htMode.textContent =
        mode === 'simple' ? 'Simple Road · beta' : 'World';
    this.#htMode?.classList.toggle('beta', mode === 'simple');
    if (this.#htMode && mode === 'simple') {
      this.#htMode.title =
        'Weaving through traffic is still too hard to teach by example. World roads work.';
    }
  }

  get learningRate(): number {
    return parseFloat(this.#htLearningRate?.value ?? '0.1');
  }

  setAccuracy(match: (boolean | null)[], pct: number | null): void {
    if (this.#htAccuracyPct) {
      this.#htAccuracyPct.textContent = pct !== null ? `${pct}%` : '—';
    }
    for (let i = 0; i < this.#htKeyEls.length && i < match.length; i++) {
      const el = this.#htKeyEls[i];
      const m = match[i];
      el.classList.remove('match', 'mismatch', 'idle');
      if (m === null) {
        el.classList.add('idle');
      } else if (m) {
        el.classList.add('match');
      } else {
        el.classList.add('mismatch');
      }
    }
  }

  setStatus(text: string): void {
    if (this.#htStatus) this.#htStatus.textContent = text;
  }

  setLearningRateChangeListener(cb: (v: number) => void): void {
    this.#onLearningRateChange = cb;
  }
  setSaveListener(cb: () => void): void {
    this.#onSave = cb;
  }
  setClearListener(cb: () => void): void {
    this.#onClear = cb;
  }
  setDownloadListener(cb: () => void): void {
    this.#onDownload = cb;
  }
  setNewBrainListener(cb: () => void): void {
    this.#onNewBrain = cb;
  }
  setRestartDriveListener(cb: () => void): void {
    this.#onRestartDrive = cb;
  }
  setCarParamsChangedListener(cb: () => void): void {
    this.#onCarParamsChanged = cb;
  }

  /** The user wants to drive the edited car. */
  setCarConfigApplyListener(cb: () => void): void {
    this.#onCarConfigApply = cb;
  }
  /** The user drops the edits: put the running car back into the form. */
  setCarConfigUndoListener(cb: () => void): void {
    this.#onCarConfigUndo = cb;
  }
  /** The user asks to switch learning; `setLearningState` shows the result. */
  setLearningListener(cb: (on: boolean) => void): void {
    this.#onLearning = cb;
  }
  /** The same for the autopilot; `setAutopilotActive` shows the result. */
  setAutopilotListener(cb: (on: boolean) => void): void {
    this.#onAutopilot = cb;
  }
  /** The user opened another tab: `learn`, `brain` or `car`. */
  selectTab(tab: string): void {
    this.#tabs.select(tab);
  }

  setTabChangeListener(cb: (tab: string) => void): void {
    this.#onTabChange = cb;
  }

  /** The open tab: `learn`, `brain` or `car`. */
  get selectedTab(): string {
    return this.#tabs.selected;
  }

  /** Whether the form shows another car than the one that is driving. */
  setCarConfigPending(pending: boolean): void {
    this.#carPending.set(pending);
    const dot = this.querySelector('#dot-car-config');
    dot?.classList.toggle('green', !pending);
    dot?.classList.toggle('orange', pending);
    const text = this.querySelector('#text-car-config');
    if (text) text.textContent = pending ? 'Not running yet' : 'Running now';
  }

  setSpeed(kmh: number): void {
    if (this.#htSpeed) {
      this.#htSpeed.textContent = `${kmh.toFixed(1)} km/h`;
    }
  }

  setLearningState(active: boolean): void {
    this.#learnSwitch.set(active);
    if (this.#htLearningState) {
      this.#htLearningState.textContent = active ? 'LEARNING' : 'PAUSED';
      this.#htLearningState.className =
        'ht-learning-state ' + (active ? 'learning' : 'paused');
    }
  }

  /** Called every frame: a view that did not change is not written. */
  setTeaching(view: TeachingView): void {
    const { step, soloSeconds, bestSoloSeconds, hint } = view;
    const percent = Math.round(view.shown * 100);
    const key = [step, percent, soloSeconds, bestSoloSeconds, hint].join('|');
    if (key === this.#shownTeaching) return;
    this.#shownTeaching = key;

    const isShowing = step === 'show';
    this.querySelectorAll<HTMLElement>('.ht-step').forEach((el) => {
      const isCurrent = el.dataset.step === step;
      el.classList.toggle('current', isCurrent);
      if (isCurrent) el.setAttribute('aria-current', 'step');
      else el.removeAttribute('aria-current');
    });
    const bar = this.querySelector<HTMLProgressElement>('#htShown');
    if (bar) {
      bar.value = percent;
      bar.hidden = !isShowing;
    }
    const button = this.querySelector('#htHandOver');
    if (button) {
      button.textContent = isShowing ? 'Let it drive now' : 'Show it more';
    }
    const solo = this.querySelector<HTMLElement>('#htSolo');
    if (solo) {
      solo.hidden = isShowing;
      solo.textContent = `On its own: ${soloSeconds} s (best ${bestSoloSeconds} s)`;
    }
    const hintLine = this.querySelector('#htHint');
    if (hintLine) hintLine.textContent = hint;
  }

  setAutopilotActive(active: boolean): void {
    this.#autopilotActive = active;
    this.#autopilotSwitch.set(active);
    if (this.#htAutopilotBanner) {
      this.#htAutopilotBanner.style.display = active ? 'block' : 'none';
    }
  }

  setWeightChangePulse(active: boolean): void {
    if (this.#htWeightIndicator) {
      this.#htWeightIndicator.classList.toggle('pulse', active);
    }
  }

  setTrainingFrames(count: number): void {
    if (this.#htTrainingFrames) {
      this.#htTrainingFrames.textContent = count.toLocaleString();
    }
  }

  /** Render the live weights and biases of each network layer. */
  setBrainInfo(layers: BrainLayerInfo[]): void {
    if (!this.#htBrainInspector) return;
    const value = (v: number): SafeHtml =>
      html`<span class="ht-brain-val ${v > 0 ? 'pos' : 'neg'}"
        >${Number(v).toFixed(2)}</span
      >`;
    setHtml(
      this.#htBrainInspector,
      html`${layers.map(
        (layer, i) =>
          html` <div class="ht-brain-layer">
            <div class="ht-brain-layer-title">
              Layer ${i + 1}: ${layer.inputCount}→${layer.outputCount}
            </div>
            <div class="ht-brain-row">
              <span class="ht-brain-label">biases:</span> ${layer.biases.map(
                (b, j) => html`${j > 0 ? ' ' : ''}${value(b)}`,
              )}
            </div>
            <div class="ht-brain-row">
              <span class="ht-brain-label">weights:</span>
            </div>
            <div class="ht-brain-weights">
              ${layer.weights.map(
                (row) =>
                  html`<div class="ht-brain-weight-row">
                    ${row.map(value)}
                  </div>`,
              )}
            </div>
          </div>`,
      )}`,
    );
  }

  setPerChannelAccuracy(pcts: (number | null)[]): void {
    const els = [
      this.#htKeyForwardPct,
      this.#htKeyLeftPct,
      this.#htKeyRightPct,
      this.#htKeyReversePct,
    ];
    for (let i = 0; i < els.length && i < pcts.length; i++) {
      if (els[i]) {
        els[i]!.textContent = pcts[i] !== null ? `${pcts[i]}%` : '\u2014';
      }
    }
  }
}

customElements.define('human-training-panel', HumanTrainingPanelElement);
