import { HUMAN_TRAINING_CONFIG_MODAL_TEMPLATE } from './humanTrainingConfigModalTemplate.js';
import type { CarInfo } from '../../car/car.js';
import { CarConfigForm } from '../molecules/carConfigForm.js';
import { wireNumInputRows } from '../molecules/numInputRow.js';
import type { KeyboardManager } from '../../input/keyboardManager.js';

export interface HumanTrainingConfigResult {
  carConfig: CarInfo;
}

export interface HumanTrainingConfigOpenOptions {
  defaults: CarInfo;
  lockedToSavedBrain: boolean;
  onStart: (result: HumanTrainingConfigResult) => void;
  onCancel: () => void;
}

export class HumanTrainingConfigModalElement extends HTMLElement {
  #options: HumanTrainingConfigOpenOptions | null = null;
  #keyboardManager: KeyboardManager | null = null;
  #form: CarConfigForm | null = null;

  /** Rendered once: a reconnect keeps the DOM, state and listeners. */
  #rendered = false;

  connectedCallback(): void {
    if (this.#rendered) return;
    this.#rendered = true;
    this.id = 'humanTrainingConfigModal';
    this.innerHTML = HUMAN_TRAINING_CONFIG_MODAL_TEMPLATE;
    this.#form = new CarConfigForm(this, 'htcCar');
    this.#bindEvents();
    wireNumInputRows(this);
  }

  open(options: HumanTrainingConfigOpenOptions): void {
    this.#options = options;
    this.#form?.write(options.defaults);
    const note = this.querySelector<HTMLElement>('#htcConfigNote');
    this.#form?.setLocked(options.lockedToSavedBrain);
    if (note) {
      note.textContent = options.lockedToSavedBrain
        ? '(locked to saved brain)'
        : '';
    }
    this.#keyboardManager?.pushBindings([
      {
        id: 'modalCancel',
        key: 'Escape',
        label: 'Esc',
        title: 'Esc \u2014 Cancel',
        group: 'Modal',
        kind: 'momentary',
        handler: {
          onKeyDown: () => this.#cancel(),
        },
      },
    ]);
    this.classList.add('open');
  }

  /** Connect the KeyboardManager for Escape key routing. */
  setKeyboardManager(km: KeyboardManager | null): void {
    this.#keyboardManager = km;
  }

  #bindEvents(): void {
    this.querySelector<HTMLButtonElement>('#htcStartBtn')?.addEventListener(
      'click',
      () => this.#start(),
    );
    this.querySelector<HTMLButtonElement>('#htcCancelBtn')?.addEventListener(
      'click',
      () => this.#cancel(),
    );
    this.querySelector<HTMLElement>('.ti-overlay')?.addEventListener(
      'click',
      (e) => {
        if ((e.target as HTMLElement).classList.contains('ti-overlay')) {
          this.#cancel();
        }
      },
    );
  }

  #start(): void {
    const options = this.#options;
    if (!options) return;
    if (!this.#form) return;
    const carConfig = this.#form.read();
    this.classList.remove('open');
    this.#keyboardManager?.popBindings();
    this.#options = null;
    options.onStart({ carConfig });
  }

  #cancel(): void {
    const options = this.#options;
    if (!options) return;
    this.classList.remove('open');
    this.#keyboardManager?.popBindings();
    this.#options = null;
    options.onCancel();
  }
}

customElements.define(
  'human-training-config-modal',
  HumanTrainingConfigModalElement,
);
