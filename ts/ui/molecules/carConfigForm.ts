import { DEFAULT_CAR_CONFIG, DEFAULT_HIDDEN_LAYERS } from '../../car/config.js';
import type { CarInfo } from '../../car/car.js';
import { inferHiddenLayers } from '../../neural-network/topology.js';
import type { IconName } from '../atoms/iconRegistry.js';
import { numInputRowHtml, readNumInput } from './numInputRow.js';

/**
 * The car-configuration form: its fields, how they are read into a `CarInfo`
 * and how a `CarInfo` is written back.
 *
 * Three places show this form — the training panel and the human-training
 * panel (inline, collapsible) and the two start dialogs. They used to carry
 * three copies of the markup and of the read/write code, which had drifted
 * (one treated a typed 0 as "use the default", two kept it). This module is
 * the only one that knows the fields; a host picks an id `prefix` so two
 * forms can live on one page (`car…` in a panel, `tiCar…` / `htcCar…` in the
 * dialogs).
 */

/** Numeric fields, keyed by the id suffix of their `<input>`. */
type NumberKey =
  | 'Height'
  | 'Width'
  | 'MaxSpeed'
  | 'Acceleration'
  | 'Friction'
  | 'RayCount'
  | 'RayLength'
  | 'RaySpread'
  | 'RayOffset';

/** Every field of the form, keyed by the id suffix of its `<input>`. */
export type CarConfigFieldKey =
  | NumberKey
  | 'HiddenLayers'
  | 'StateAware'
  | 'RealisticPhysics';

interface NumberField {
  key: NumberKey;
  label: string;
  icon: IconName;
  min: number;
  max: number;
  step: number;
  title: string;
  /** Whole numbers only. */
  int: boolean;
  /** Value an inline panel shows before a config is written into it. */
  initial: number;
  /** Used when the field is empty, not a number, or a 0 its `min` forbids. */
  fallback: number;
  get: (info: CarInfo) => number;
}

const SENSOR = DEFAULT_CAR_CONFIG.sensor;

const NUMBER_FIELDS: Record<NumberKey, NumberField> = {
  Height: {
    key: 'Height',
    label: 'Height',
    icon: 'height',
    min: 20,
    max: 150,
    step: 5,
    title: 'Car height',
    int: true,
    initial: 63,
    fallback: DEFAULT_CAR_CONFIG.height,
    get: (c) => c.height,
  },
  Width: {
    key: 'Width',
    label: 'Width',
    icon: 'width',
    min: 10,
    max: 100,
    step: 5,
    title: 'Car width',
    int: true,
    initial: 25,
    fallback: DEFAULT_CAR_CONFIG.width,
    get: (c) => c.width,
  },
  MaxSpeed: {
    key: 'MaxSpeed',
    label: 'Max Speed',
    icon: 'rocket',
    min: 1,
    max: 20,
    step: 0.01,
    title: 'Car maximum speed',
    int: false,
    initial: 3.24,
    fallback: DEFAULT_CAR_CONFIG.maxSpeed,
    get: (c) => c.maxSpeed,
  },
  Acceleration: {
    key: 'Acceleration',
    label: 'Accel',
    icon: 'bolt',
    min: 0.001,
    max: 1,
    step: 0.001,
    title: 'Car acceleration',
    int: false,
    initial: 0.01,
    fallback: DEFAULT_CAR_CONFIG.acceleration,
    get: (c) => c.acceleration,
  },
  Friction: {
    key: 'Friction',
    label: 'Friction',
    icon: 'tire',
    min: 0.001,
    max: 0.5,
    step: 0.001,
    title: 'Car friction',
    int: false,
    initial: 0.002,
    fallback: DEFAULT_CAR_CONFIG.friction,
    get: (c) => c.friction,
  },
  RayCount: {
    key: 'RayCount',
    label: 'Rays',
    icon: 'antenna',
    min: 1,
    max: 20,
    step: 1,
    title: 'Sensor ray count',
    int: true,
    initial: 5,
    fallback: SENSOR.rayCount,
    get: (c) => c.sensor.rayCount,
  },
  RayLength: {
    key: 'RayLength',
    label: 'Ray Len',
    icon: 'ruler',
    min: 50,
    max: 500,
    step: 10,
    title: 'Sensor ray length',
    int: true,
    initial: 150,
    fallback: SENSOR.rayLength,
    get: (c) => c.sensor.rayLength,
  },
  RaySpread: {
    key: 'RaySpread',
    label: 'Ray Spread',
    icon: 'flashlight',
    min: 0.1,
    max: 6.28,
    step: 0.1,
    title: 'Sensor ray spread (radians)',
    int: false,
    initial: 1.57,
    fallback: SENSOR.raySpread,
    get: (c) => c.sensor.raySpread,
  },
  RayOffset: {
    key: 'RayOffset',
    label: 'Ray Offset',
    icon: 'compass',
    min: -3.14,
    max: 3.14,
    step: 0.1,
    title: 'Sensor ray offset (radians)',
    int: false,
    initial: 0,
    fallback: SENSOR.rayOffset,
    get: (c) => c.sensor.rayOffset,
  },
};

const NUMBER_KEYS = Object.keys(NUMBER_FIELDS) as NumberKey[];

const FIELD_KEYS: CarConfigFieldKey[] = [
  ...NUMBER_KEYS,
  'HiddenLayers',
  'StateAware',
  'RealisticPhysics',
];

/** Field order of each layout; `HiddenLayers` is the one text field. */
const PANEL_ORDER: (NumberKey | 'HiddenLayers')[] = [
  'Height',
  'Width',
  'HiddenLayers',
  'MaxSpeed',
  'Acceleration',
  'Friction',
  'RayCount',
  'RayLength',
  'RaySpread',
  'RayOffset',
];
const DIALOG_ORDER: (NumberKey | 'HiddenLayers')[] = [
  'Height',
  'Width',
  'MaxSpeed',
  'HiddenLayers',
  'Acceleration',
  'Friction',
  'RayCount',
  'RayLength',
  'RaySpread',
  'RayOffset',
];

const HIDDEN_LAYERS_TITLE =
  'Hidden layer sizes (comma-separated, e.g. 6 or 8,6)';
const STATE_AWARE_DESC = `Doubles the network inputs — each ray reports the nearby traffic-control
        state as a second value (2 inputs per ray instead of 1).`;
const STATE_AWARE_DESC_FRESH_BRAIN = `Doubles the network inputs — each ray reports the nearby
        traffic-control state as a second value. Changing this starts a fresh brain.`;
const REALISTIC_PHYSICS_DESC = `Speed-dependent steering, drag, braking, and engine power curve
        instead of the flat-friction, constant-turn-rate arcade model.`;
/** Appended to the fields that decide the network's shape. */
const FRESH_BRAIN_NOTE = 'Changing this starts a fresh brain.';
/** Fields whose value fixes the brain topology. */
const TOPOLOGY_FIELDS: ReadonlySet<string> = new Set(['RayCount']);

export interface CarConfigFieldsOptions {
  /** Id prefix of every input, e.g. `car` → `#carMaxSpeed`. */
  prefix: string;
  /**
   * `panel`: the compact inline grid of a side panel, pre-filled with the
   * default car. `dialog`: the roomier grid of a start dialog, left empty
   * until a config is written into it.
   */
  layout: 'panel' | 'dialog';
  /**
   * Say on the topology fields that changing them starts a fresh brain (the
   * human-training panel rebuilds the car live, keeping the brain otherwise).
   */
  freshBrainNote?: boolean;
}

function hiddenLayersHtml(o: CarConfigFieldsOptions): string {
  const id = `${o.prefix}HiddenLayers`;
  const title = o.freshBrainNote
    ? `${HIDDEN_LAYERS_TITLE}. ${FRESH_BRAIN_NOTE}`
    : HIDDEN_LAYERS_TITLE;
  const label =
    '<span class="ctrl-label"><app-icon name="graph"></app-icon> Hidden Layers</span>';
  if (o.layout === 'panel') {
    return `
    <div class="ctrl ctrl-wide">
      ${label}
      <input type="text" id="${id}" value="${DEFAULT_HIDDEN_LAYERS.join(', ')}" title="${title}" />
    </div>`;
  }
  return `
    <div class="ctrl">
      ${label}
      <div class="num-input-row">
        <span class="num-btn ti-btn-spacer" aria-hidden="true"></span>
        <input type="text" id="${id}" class="ti-text-input" title="${title}" />
        <span class="num-btn ti-btn-spacer" aria-hidden="true"></span>
      </div>
    </div>`;
}

function checkboxHtml(
  o: CarConfigFieldsOptions,
  key: 'StateAware' | 'RealisticPhysics',
  icon: IconName,
  label: string,
  description: string,
): string {
  const wrapperClass =
    o.layout === 'panel'
      ? 'ctrl ctrl-wide ti-checkbox-ctrl'
      : 'ctrl ti-checkbox-ctrl';
  return `
    <div class="${wrapperClass}">
      <label class="ti-checkbox-label">
        <input type="checkbox" id="${o.prefix}${key}" />
        <span class="ctrl-label"><app-icon name="${icon}"></app-icon> ${label}</span>
      </label>
      <span class="ti-field-desc">
        ${description}
      </span>
    </div>`;
}

/**
 * Markup of the form's fields, to be placed inside the host's grid element.
 * A static string built from the field table above (no user data).
 */
export function carConfigFieldsHtml(o: CarConfigFieldsOptions): string {
  const order = o.layout === 'panel' ? PANEL_ORDER : DIALOG_ORDER;
  const rows = order.map((key) => {
    if (key === 'HiddenLayers') return hiddenLayersHtml(o);
    const f = NUMBER_FIELDS[key];
    return numInputRowHtml({
      id: `${o.prefix}${f.key}`,
      label: f.label,
      icon: f.icon,
      value: o.layout === 'panel' ? f.initial : undefined,
      min: f.min,
      max: f.max,
      step: f.step,
      title:
        o.freshBrainNote && TOPOLOGY_FIELDS.has(f.key)
          ? `${f.title}. ${FRESH_BRAIN_NOTE}`
          : f.title,
    });
  });

  const checkboxes =
    checkboxHtml(
      o,
      'StateAware',
      'traffic-light',
      'State Aware',
      o.freshBrainNote ? STATE_AWARE_DESC_FRESH_BRAIN : STATE_AWARE_DESC,
    ) +
    checkboxHtml(
      o,
      'RealisticPhysics',
      'bolt',
      'Realistic Physics',
      REALISTIC_PHYSICS_DESC,
    );

  return (
    rows.join('') +
    (o.layout === 'panel'
      ? checkboxes
      : `
    <div class="ti-toggle-row ctrl-wide">${checkboxes}
    </div>`)
  );
}

/**
 * Parse a "8, 6" hidden-layers text into layer sizes. Anything that is not a
 * positive whole number is dropped; nothing usable gives the default layers.
 */
export function parseHiddenLayers(value: string): number[] {
  const parts = value
    .split(',')
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => !Number.isNaN(n) && n > 0);
  return parts.length > 0 ? parts : [...DEFAULT_HIDDEN_LAYERS];
}

/** The hidden layers a `CarInfo` describes: stated, or read from its brain. */
export function hiddenLayersOf(info: CarInfo): number[] {
  return (
    info.hiddenLayers ??
    inferHiddenLayers(info.brain) ?? [...DEFAULT_HIDDEN_LAYERS]
  );
}

/**
 * Reads and writes one rendered car-config form. Build it after the markup
 * from {@link carConfigFieldsHtml} (same `prefix`) is in `root`.
 */
export class CarConfigForm {
  #inputs = new Map<CarConfigFieldKey, HTMLInputElement>();

  constructor(root: ParentNode, prefix: string) {
    for (const key of FIELD_KEYS) {
      const el = root.querySelector<HTMLInputElement>(`#${prefix}${key}`);
      if (el) this.#inputs.set(key, el);
    }
  }

  /** The `<input>` of a field, or `null` when the markup omits it. */
  input(key: CarConfigFieldKey): HTMLInputElement | null {
    return this.#inputs.get(key) ?? null;
  }

  /** Every input of the form, in field order. */
  get inputs(): HTMLInputElement[] {
    return [...this.#inputs.values()];
  }

  /**
   * The configuration the form currently shows. A field that is empty, not
   * a number, or a 0 its `min` does not allow reads as the default car's
   * value, so the result is always a usable car.
   */
  read(): CarInfo {
    const num = (key: NumberKey): number => {
      const f = NUMBER_FIELDS[key];
      return readNumInput(this.input(key), f.fallback, f.int);
    };
    const hidden = this.input('HiddenLayers');
    return {
      maxSpeed: num('MaxSpeed'),
      acceleration: num('Acceleration'),
      friction: num('Friction'),
      width: num('Width'),
      height: num('Height'),
      hiddenLayers: hidden
        ? parseHiddenLayers(hidden.value)
        : [...DEFAULT_HIDDEN_LAYERS],
      physicsModel: this.input('RealisticPhysics')?.checked
        ? 'realistic'
        : 'arcade',
      sensor: {
        rayCount: num('RayCount'),
        rayLength: num('RayLength'),
        raySpread: num('RaySpread'),
        rayOffset: num('RayOffset'),
        stateAware: this.input('StateAware')?.checked ?? false,
      },
    };
  }

  /**
   * Show `info` in the form. Hidden layers come from `info.hiddenLayers`, or
   * from the stored brain (legacy `.car` files omit the field — without this
   * the form would keep another topology and the trained brain would be
   * dropped as incompatible), or the default layers.
   */
  write(info: CarInfo): void {
    for (const key of NUMBER_KEYS) {
      const el = this.input(key);
      if (el) el.value = String(NUMBER_FIELDS[key].get(info));
    }
    const hidden = this.input('HiddenLayers');
    if (hidden) hidden.value = hiddenLayersOf(info).join(', ');
    const stateAware = this.input('StateAware');
    if (stateAware) stateAware.checked = info.sensor.stateAware ?? false;
    const realistic = this.input('RealisticPhysics');
    if (realistic) realistic.checked = info.physicsModel === 'realistic';
  }

  /** Disable (or re-enable) every input and its +/- buttons. */
  setLocked(locked: boolean): void {
    for (const el of this.#inputs.values()) {
      el.disabled = locked;
      el
        .closest('.num-input-row')
        ?.querySelectorAll<HTMLButtonElement>('button.num-btn')
        .forEach((btn) => {
          btn.disabled = locked;
        });
    }
  }
}
