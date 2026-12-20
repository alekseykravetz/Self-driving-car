// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CarConfigForm,
  carConfigFieldsHtml,
  hiddenLayersOf,
  parseHiddenLayers,
} from '../../../ts/ui/molecules/carConfigForm.js';
import { CarConfigPanel } from '../../../ts/ui/molecules/carConfigPanel.js';
import {
  DEFAULT_CAR_CONFIG,
  DEFAULT_HIDDEN_LAYERS,
} from '../../../ts/car/config.js';
import type { CarInfo } from '../../../ts/car/car.js';

const CAR: CarInfo = {
  maxSpeed: 7.5,
  acceleration: 0.25,
  friction: 0.04,
  width: 35,
  height: 70,
  hiddenLayers: [8, 6],
  physicsModel: 'realistic',
  sensor: {
    rayCount: 9,
    rayLength: 220,
    raySpread: 2.1,
    rayOffset: -0.3,
    stateAware: true,
  },
};

function mount(
  prefix: string,
  layout: 'panel' | 'dialog',
  freshBrainNote = false,
): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = carConfigFieldsHtml({ prefix, layout, freshBrainNote });
  document.body.appendChild(root);
  return root;
}

const FIELD_SUFFIXES = [
  'Height',
  'Width',
  'MaxSpeed',
  'Acceleration',
  'Friction',
  'RayCount',
  'RayLength',
  'RaySpread',
  'RayOffset',
  'HiddenLayers',
  'StateAware',
  'RealisticPhysics',
];

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('carConfigFieldsHtml', () => {
  it.each(['panel', 'dialog'] as const)(
    'renders every field once with the prefix (%s layout)',
    (layout) => {
      const root = mount('xCar', layout);
      for (const suffix of FIELD_SUFFIXES) {
        expect(root.querySelectorAll(`#xCar${suffix}`)).toHaveLength(1);
      }
      expect(root.querySelectorAll('input')).toHaveLength(
        FIELD_SUFFIXES.length,
      );
    },
  );

  it('pre-fills a panel and leaves a dialog empty', () => {
    const panel = mount('a', 'panel');
    const dialog = mount('b', 'dialog');
    expect(panel.querySelector<HTMLInputElement>('#aRayCount')?.value).toBe(
      '5',
    );
    expect(panel.querySelector<HTMLInputElement>('#aHiddenLayers')?.value).toBe(
      DEFAULT_HIDDEN_LAYERS.join(', '),
    );
    expect(dialog.querySelector<HTMLInputElement>('#bRayCount')?.value).toBe(
      '',
    );
    expect(
      dialog.querySelector<HTMLInputElement>('#bHiddenLayers')?.value,
    ).toBe('');
  });

  it('marks the topology fields when a change starts a fresh brain', () => {
    const plain = mount('a', 'panel');
    const noted = mount('b', 'panel', true);
    const note = 'Changing this starts a fresh brain.';
    expect(plain.innerHTML).not.toContain(note);
    for (const suffix of ['RayCount', 'HiddenLayers']) {
      expect(
        noted.querySelector<HTMLInputElement>(`#b${suffix}`)?.title,
      ).toContain(note);
    }
    expect(noted.querySelector<HTMLInputElement>('#bWidth')?.title).toBe(
      'Car width',
    );
  });

  it('two forms with different prefixes coexist on one page', () => {
    const one = new CarConfigForm(mount('one', 'panel'), 'one');
    const two = new CarConfigForm(mount('two', 'dialog'), 'two');
    one.write(CAR);
    two.write({ ...CAR, width: 60 });
    expect(one.read().width).toBe(35);
    expect(two.read().width).toBe(60);
  });
});

describe('CarConfigForm', () => {
  it('reads back exactly what was written', () => {
    const form = new CarConfigForm(mount('car', 'dialog'), 'car');
    form.write(CAR);
    expect(form.read()).toEqual(CAR);
  });

  it('exposes its inputs by key', () => {
    const form = new CarConfigForm(mount('car', 'panel'), 'car');
    expect(form.inputs).toHaveLength(FIELD_SUFFIXES.length);
    expect(form.input('MaxSpeed')?.id).toBe('carMaxSpeed');
    expect(new CarConfigForm(document.body, 'nope').input('Width')).toBeNull();
  });

  it('an empty dialog reads as the default car', () => {
    const form = new CarConfigForm(mount('car', 'dialog'), 'car');
    const info = form.read();
    expect(info.maxSpeed).toBe(DEFAULT_CAR_CONFIG.maxSpeed);
    expect(info.width).toBe(DEFAULT_CAR_CONFIG.width);
    expect(info.height).toBe(DEFAULT_CAR_CONFIG.height);
    expect(info.sensor).toEqual({
      ...DEFAULT_CAR_CONFIG.sensor,
      stateAware: false,
    });
    expect(info.hiddenLayers).toEqual(DEFAULT_HIDDEN_LAYERS);
    expect(info.physicsModel).toBe('arcade');
  });

  it('a form with no markup still reads a usable car', () => {
    const info = new CarConfigForm(document.body, 'missing').read();
    expect(info.width).toBe(DEFAULT_CAR_CONFIG.width);
    expect(info.hiddenLayers).toEqual(DEFAULT_HIDDEN_LAYERS);
    expect(info.sensor.stateAware).toBe(false);
  });

  it('a 0 falls back where the field has a positive minimum', () => {
    const form = new CarConfigForm(mount('car', 'dialog'), 'car');
    form.write(CAR);
    for (const key of [
      'Width',
      'Height',
      'MaxSpeed',
      'Acceleration',
      'Friction',
      'RayCount',
      'RayLength',
      'RaySpread',
    ] as const) {
      form.input(key)!.value = '0';
    }
    const info = form.read();
    expect(info.width).toBe(DEFAULT_CAR_CONFIG.width);
    expect(info.height).toBe(DEFAULT_CAR_CONFIG.height);
    expect(info.maxSpeed).toBe(DEFAULT_CAR_CONFIG.maxSpeed);
    expect(info.acceleration).toBe(DEFAULT_CAR_CONFIG.acceleration);
    expect(info.friction).toBe(DEFAULT_CAR_CONFIG.friction);
    expect(info.sensor.rayCount).toBe(DEFAULT_CAR_CONFIG.sensor.rayCount);
    expect(info.sensor.rayLength).toBe(DEFAULT_CAR_CONFIG.sensor.rayLength);
    expect(info.sensor.raySpread).toBe(DEFAULT_CAR_CONFIG.sensor.raySpread);
  });

  it('keeps a 0 ray offset, the one field whose range includes it', () => {
    const form = new CarConfigForm(mount('car', 'dialog'), 'car');
    form.write(CAR);
    form.input('RayOffset')!.value = '0';
    expect(form.read().sensor.rayOffset).toBe(0);
  });

  it('truncates whole-number fields and keeps decimals elsewhere', () => {
    const form = new CarConfigForm(mount('car', 'dialog'), 'car');
    form.write(CAR);
    form.input('RayCount')!.value = '7.9';
    form.input('Width')!.value = '42.6';
    form.input('MaxSpeed')!.value = '4.25';
    const info = form.read();
    expect(info.sensor.rayCount).toBe(7);
    expect(info.width).toBe(42);
    expect(info.maxSpeed).toBe(4.25);
  });

  it('write() takes hidden layers from the brain of a legacy car', () => {
    const form = new CarConfigForm(mount('car', 'dialog'), 'car');
    const legacy: CarInfo = {
      ...CAR,
      hiddenLayers: undefined,
      brain: {
        levels: [
          { inputs: [0, 0, 0], outputs: [0, 0, 0, 0, 0] },
          { inputs: [0, 0, 0, 0, 0], outputs: [0, 0, 0] },
          { inputs: [0, 0, 0], outputs: [0, 0, 0, 0] },
        ],
        // Only the layer sizes matter here; a saved brain is typed `Brain`.
      } as unknown as CarInfo['brain'],
    };
    form.write(legacy);
    expect(form.input('HiddenLayers')?.value).toBe('5, 3');
    expect(form.read().hiddenLayers).toEqual([5, 3]);
  });

  it('write() falls back to the default layers and unchecked boxes', () => {
    const form = new CarConfigForm(mount('car', 'dialog'), 'car');
    form.write(CAR);
    form.write({
      ...CAR,
      hiddenLayers: undefined,
      physicsModel: undefined,
      sensor: { ...CAR.sensor, stateAware: undefined },
    });
    expect(form.input('HiddenLayers')?.value).toBe(
      DEFAULT_HIDDEN_LAYERS.join(', '),
    );
    expect(form.input('StateAware')?.checked).toBe(false);
    expect(form.input('RealisticPhysics')?.checked).toBe(false);
  });

  it('setLocked disables every input and its +/- buttons, and back', () => {
    const root = mount('car', 'dialog');
    const form = new CarConfigForm(root, 'car');
    const buttons = [
      ...root.querySelectorAll<HTMLButtonElement>('button.num-btn'),
    ];
    expect(buttons.length).toBe(18);

    form.setLocked(true);
    expect(form.inputs.every((el) => el.disabled)).toBe(true);
    expect(buttons.every((b) => b.disabled)).toBe(true);

    form.setLocked(false);
    expect(form.inputs.some((el) => el.disabled)).toBe(false);
    expect(buttons.some((b) => b.disabled)).toBe(false);
  });
});

describe('parseHiddenLayers', () => {
  it('parses a comma-separated list', () => {
    expect(parseHiddenLayers('8, 6')).toEqual([8, 6]);
    expect(parseHiddenLayers(' 12 ')).toEqual([12]);
  });

  it('drops what is not a positive whole number', () => {
    expect(parseHiddenLayers('8, x, 0, -3, 6')).toEqual([8, 6]);
    expect(parseHiddenLayers('4.9')).toEqual([4]);
  });

  it('reads decimal, never octal or hex', () => {
    expect(parseHiddenLayers('010')).toEqual([10]);
    expect(parseHiddenLayers('0x10')).toEqual([...DEFAULT_HIDDEN_LAYERS]);
  });

  it('gives a fresh copy of the default when nothing is usable', () => {
    const layers = parseHiddenLayers('');
    expect(layers).toEqual(DEFAULT_HIDDEN_LAYERS);
    expect(layers).not.toBe(DEFAULT_HIDDEN_LAYERS);
    expect(parseHiddenLayers('a, b')).toEqual(DEFAULT_HIDDEN_LAYERS);
  });
});

describe('hiddenLayersOf', () => {
  it('prefers the stated layers over the brain', () => {
    expect(hiddenLayersOf(CAR)).toEqual([8, 6]);
  });

  it('defaults when neither layers nor a brain are present', () => {
    const layers = hiddenLayersOf({ ...CAR, hiddenLayers: undefined });
    expect(layers).toEqual(DEFAULT_HIDDEN_LAYERS);
    expect(layers).not.toBe(DEFAULT_HIDDEN_LAYERS);
  });
});

describe('CarConfigPanel (inline section)', () => {
  function mountPanel(): { host: HTMLElement; onChange: () => void } {
    const host = document.createElement('div');
    host.innerHTML = `
      <div id="carConfigSection" class="collapsed">
        <button id="carConfigToggle"></button>
        <div id="carConfigSummary"></div>
        <div>${carConfigFieldsHtml({ prefix: 'car', layout: 'panel' })}</div>
      </div>`;
    document.body.appendChild(host);
    return { host, onChange: vi.fn() };
  }

  it('reads and writes through the shared form', () => {
    const { host, onChange } = mountPanel();
    const panel = new CarConfigPanel(host, onChange);
    panel.setCarSettings(CAR);
    expect(panel.getCarSettings()).toEqual(CAR);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows one summary chip per setting and refreshes it on write', () => {
    const { host, onChange } = mountPanel();
    const panel = new CarConfigPanel(host, onChange);
    const chips = () =>
      [...host.querySelectorAll('#carConfigSummary .cfg-chip-value')].map(
        (el) => el.textContent,
      );
    expect(chips()).toHaveLength(12);
    panel.setCarSettings(CAR);
    expect(chips()).toEqual([
      '70',
      '35',
      '8, 6',
      '7.5',
      '0.25',
      '0.04',
      '9',
      '220',
      '2.1',
      '-0.3',
      'yes',
      'realistic',
    ]);
  });

  it('reports a changed field and steps it with the +/- buttons', () => {
    const { host, onChange } = mountPanel();
    const panel = new CarConfigPanel(host, onChange);
    panel.setCarSettings(CAR);
    host
      .querySelector<HTMLButtonElement>(
        '.num-btn-inc[data-target="carRayCount"]',
      )
      ?.click();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(panel.getCarSettings().sensor.rayCount).toBe(10);
  });

  it('a car without stated layers or a brain shows the default layers', () => {
    const { host, onChange } = mountPanel();
    const panel = new CarConfigPanel(host, onChange);
    panel.setCarSettings(CAR);
    panel.setCarSettings({ ...CAR, hiddenLayers: undefined });
    expect(panel.getCarSettings().hiddenLayers).toEqual(DEFAULT_HIDDEN_LAYERS);
  });

  it('toggles the collapsed state', () => {
    const { host, onChange } = mountPanel();
    new CarConfigPanel(host, onChange);
    const section = host.querySelector('#carConfigSection');
    host.querySelector<HTMLButtonElement>('#carConfigToggle')?.click();
    expect(section?.classList.contains('collapsed')).toBe(false);
  });
});
