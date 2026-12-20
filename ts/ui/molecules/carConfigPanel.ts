import { DEFAULT_CAR_CONFIG } from '../../car/config.js';
import type { CarInfo } from '../../car/car.js';
import { html, setHtml } from '../atoms/html.js';
import type { IconName } from '../atoms/iconRegistry.js';
import { CarConfigForm } from './carConfigForm.js';
import type { CarConfigFieldKey } from './carConfigForm.js';
import { wireNumInputRows } from './numInputRow.js';

/** One chip of the collapsed summary: icon, tooltip, and how to read it. */
type SummaryChip = [
  icon: IconName,
  label: string,
  value: (form: CarConfigForm) => string,
];

/** The text of a field, or `fallback` when it is empty or missing. */
const text =
  (key: CarConfigFieldKey, fallback = '') =>
  (form: CarConfigForm): string => {
    const value = form.input(key)?.value.trim() ?? '';
    return value !== '' ? value : fallback;
  };

const SUMMARY_CHIPS: SummaryChip[] = [
  ['height', 'Height', text('Height', String(DEFAULT_CAR_CONFIG.height))],
  ['width', 'Width', text('Width', String(DEFAULT_CAR_CONFIG.width))],
  ['brain', 'Hidden Layers', text('HiddenLayers')],
  ['rocket', 'Max Speed', text('MaxSpeed')],
  ['bolt', 'Accel', text('Acceleration')],
  ['tire', 'Friction', text('Friction')],
  ['antenna', 'Rays', text('RayCount')],
  ['ruler', 'Ray Len', text('RayLength')],
  ['flashlight', 'Ray Spread', text('RaySpread')],
  ['target', 'Ray Offset', text('RayOffset')],
  [
    'brain',
    'State Aware',
    (form) => (form.input('StateAware')?.checked ? 'yes' : 'no'),
  ],
  [
    'bolt',
    'Physics',
    (form) =>
      form.input('RealisticPhysics')?.checked ? 'realistic' : 'arcade',
  ],
];

/**
 * The collapsible car-config section of a side panel: the shared
 * {@link CarConfigForm} (id prefix `car`) plus the collapse toggle and the
 * chip summary shown while collapsed.
 */
export class CarConfigPanel {
  #onCarParamsChanged: () => void;
  #form: CarConfigForm;
  #section: HTMLElement | null;
  #summary: HTMLElement | null;

  constructor(host: HTMLElement, onCarParamsChanged: () => void) {
    this.#onCarParamsChanged = onCarParamsChanged;
    this.#form = new CarConfigForm(host, 'car');
    this.#section = host.querySelector('#carConfigSection');
    this.#summary = host.querySelector('#carConfigSummary');
    this.#addEventListeners(host);
    this.#updateSummary();
  }

  #addEventListeners(host: HTMLElement): void {
    host.querySelector('#carConfigToggle')?.addEventListener('click', () => {
      this.#section?.classList.toggle('collapsed');
    });

    // Numeric +/- buttons scoped to this section only — the training-param
    // buttons (carCount/poolCount/threshold/idleRange) live outside
    // #carConfigSection and are wired by the panel element itself.
    if (this.#section) wireNumInputRows(this.#section);

    // A changed car parameter restarts training / rebuilds the car.
    for (const input of this.#form.inputs) {
      input.addEventListener('change', () => {
        this.#updateSummary();
        this.#onCarParamsChanged();
      });
    }
  }

  /** Rebuild the collapsed car-config summary (icon + readonly value). */
  #updateSummary(): void {
    if (!this.#summary) return;
    setHtml(
      this.#summary,
      html`${SUMMARY_CHIPS.map(
        ([icon, label, value]) =>
          html`<span class="cfg-chip" title="${label}"
            ><span class="cfg-chip-emoji"
              ><app-icon name="${icon}"></app-icon></span
            ><span class="cfg-chip-value">${value(this.#form)}</span></span
          >`,
      )}`,
    );
  }

  public getCarSettings(): CarInfo {
    return this.#form.read();
  }

  public setCarSettings(info: CarInfo): void {
    this.#form.write(info);
    this.#updateSummary();
  }
}
