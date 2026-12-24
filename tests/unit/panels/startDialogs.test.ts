// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TrainingInitModalElement } from '../../../ts/ui/organisms/trainingInitModal.js';
import type {
  TrainingInitDefaults,
  TrainingInitResult,
} from '../../../ts/ui/organisms/trainingInitModal.js';
import { HumanTrainingConfigModalElement } from '../../../ts/ui/organisms/humanTrainingConfigModal.js';
import { DEFAULT_CAR_CONFIG } from '../../../ts/car/config.js';
import type { CarInfo } from '../../../ts/car/car.js';

const CAR: CarInfo = {
  maxSpeed: 6,
  acceleration: 0.3,
  friction: 0.05,
  width: 30,
  height: 50,
  hiddenLayers: [7],
  physicsModel: 'arcade',
  sensor: {
    rayCount: 7,
    rayLength: 200,
    raySpread: 1.2,
    rayOffset: 0,
    stateAware: false,
  },
};

const DEFAULTS: TrainingInitDefaults = {
  carCount: 100,
  poolSize: 10,
  mutationRate: 0.1,
  idleRange: 1000,
  carConfig: CAR,
};

function input(root: HTMLElement, id: string): HTMLInputElement {
  const el = root.querySelector<HTMLInputElement>(`#${id}`);
  if (!el) throw new Error(`missing #${id}`);
  return el;
}

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
  clear: () => stored.clear(),
});

beforeEach(() => {
  document.body.innerHTML = '';
  stored.clear();
});

describe('<training-init-modal>', () => {
  function open(isWorldMode = false): {
    modal: TrainingInitModalElement;
    start: () => TrainingInitResult;
    onCancel: () => void;
  } {
    const modal = new TrainingInitModalElement();
    document.body.appendChild(modal);
    const onStart = vi.fn<(r: TrainingInitResult) => void>();
    const onCancel = vi.fn();
    modal.open({
      context: 'entry',
      defaults: DEFAULTS,
      isWorldMode,
      onStart,
      onCancel,
    });
    return {
      modal,
      onCancel,
      start: () => {
        input(modal, 'tiStartBtn').click();
        const result = onStart.mock.calls.at(-1)?.[0];
        if (!result) throw new Error('onStart was not called');
        return result;
      },
    };
  }

  it('a car count of 0 gives 0 AI cars, not the default', () => {
    const { modal, start } = open();
    input(modal, 'tiCarCount').value = '0';
    expect(start().carCount).toBe(0);
  });

  it('an emptied training field falls back to the value it opened with', () => {
    const { modal, start } = open();
    input(modal, 'tiCarCount').value = '';
    input(modal, 'tiMutation').value = 'abc';
    const result = start();
    expect(result.carCount).toBe(100);
    expect(result.mutationRate).toBe(0.1);
  });

  it('a 0 falls back where the field has a positive minimum', () => {
    const { modal, start } = open();
    for (const id of ['tiPoolCount', 'tiMutation', 'tiIdleRange']) {
      expect(parseFloat(input(modal, id).min)).toBeGreaterThan(0);
      input(modal, id).value = '0';
    }
    const result = start();
    expect(result.poolSize).toBe(10);
    expect(result.mutationRate).toBe(0.1);
    expect(result.idleRange).toBe(1000);
  });

  it('with no saved pool and no car, starts fresh with editable defaults', () => {
    const { modal, start } = open(false);
    expect(modal.classList.contains('open')).toBe(true);
    expect(input(modal, 'tiCarWidth').disabled).toBe(false);
    const result = start();
    expect(result.brainSource).toBe('fresh');
    // Simple-road fresh defaults: the smaller, faster arcade car.
    expect(result.carConfig.width).toBe(30);
    expect(result.carConfig.maxSpeed).toBe(3.5);
    expect(result.carConfig.physicsModel).toBe('arcade');
    expect(result.carConfig.sensor.rayCount).toBe(
      DEFAULT_CAR_CONFIG.sensor.rayCount,
    );
    expect(modal.classList.contains('open')).toBe(false);
  });

  it('world mode starts fresh with the realistic default car', () => {
    const result = open(true).start();
    expect(result.carConfig.width).toBe(DEFAULT_CAR_CONFIG.width);
    expect(result.carConfig.maxSpeed).toBe(DEFAULT_CAR_CONFIG.maxSpeed);
    expect(result.carConfig.physicsModel).toBe('realistic');
  });

  it('starts fresh with the car the page hands over', () => {
    const modal = new TrainingInitModalElement();
    document.body.appendChild(modal);
    const onStart = vi.fn<(r: TrainingInitResult) => void>();
    modal.open({
      context: 'new',
      defaults: DEFAULTS,
      isWorldMode: true,
      freshCarConfig: CAR,
      onStart,
      onCancel: vi.fn(),
    });
    expect(input(modal, 'tiCarMaxSpeed').disabled).toBe(false);
    input(modal, 'tiStartBtn').click();
    expect(onStart.mock.calls[0][0].brainSource).toBe('fresh');
    expect(onStart.mock.calls[0][0].carConfig).toEqual(CAR);
  });

  it('reports an edited car field', () => {
    const { modal, start } = open();
    input(modal, 'tiCarRayCount').value = '11';
    input(modal, 'tiCarHiddenLayers').value = '9, 4';
    input(modal, 'tiCarStateAware').checked = true;
    const { carConfig } = start();
    expect(carConfig.sensor.rayCount).toBe(11);
    expect(carConfig.hiddenLayers).toEqual([9, 4]);
    expect(carConfig.sensor.stateAware).toBe(true);
  });

  it('a saved pool locks the car fields to the pool car', () => {
    stored.set('bestPool', JSON.stringify([CAR, CAR, CAR]));
    const { modal, start } = open();
    expect(input(modal, 'tiCarWidth').disabled).toBe(true);
    expect(input(modal, 'tiCarWidth').value).toBe('30');
    expect(input(modal, 'tiPoolCount').value).toBe('3');
    const result = start();
    expect(result.brainSource).toBe('pool');
    expect(result.carConfig).toEqual(CAR);
    expect(result.poolSize).toBe(3);
  });

  it('cancel closes without starting', () => {
    const { modal, onCancel } = open();
    input(modal, 'tiCancelBtn').click();
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(modal.classList.contains('open')).toBe(false);
  });
});

describe('<human-training-config-modal>', () => {
  function open(locked: boolean): {
    modal: HumanTrainingConfigModalElement;
    start: () => CarInfo;
    onCancel: () => void;
  } {
    const modal = new HumanTrainingConfigModalElement();
    document.body.appendChild(modal);
    const onStart = vi.fn<(r: { carConfig: CarInfo }) => void>();
    const onCancel = vi.fn();
    modal.open({
      defaults: CAR,
      lockedToSavedBrain: locked,
      onStart,
      onCancel,
    });
    return {
      modal,
      onCancel,
      start: () => {
        input(modal, 'htcStartBtn').click();
        const result = onStart.mock.calls.at(-1)?.[0];
        if (!result) throw new Error('onStart was not called');
        return result.carConfig;
      },
    };
  }

  it('opens pre-filled and returns the car it shows', () => {
    const { modal, start } = open(false);
    expect(input(modal, 'htcCarMaxSpeed').value).toBe('6');
    expect(input(modal, 'htcCarMaxSpeed').disabled).toBe(false);
    expect(start()).toEqual(CAR);
    expect(modal.classList.contains('open')).toBe(false);
  });

  it('reports an edited field; a zeroed one falls back to the default', () => {
    const { modal, start } = open(false);
    input(modal, 'htcCarWidth').value = '44';
    input(modal, 'htcCarRayLength').value = '0';
    input(modal, 'htcCarRealisticPhysics').checked = true;
    const car = start();
    expect(car.width).toBe(44);
    expect(car.sensor.rayLength).toBe(DEFAULT_CAR_CONFIG.sensor.rayLength);
    expect(car.physicsModel).toBe('realistic');
  });

  it('locks every field to a saved brain and says so', () => {
    const { modal } = open(true);
    expect(input(modal, 'htcCarRayCount').disabled).toBe(true);
    expect(modal.querySelector('#htcConfigNote')?.textContent).toBe(
      '(locked to saved brain)',
    );
  });

  it('cancel closes without starting', () => {
    const { modal, onCancel } = open(false);
    input(modal, 'htcCancelBtn').click();
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(modal.classList.contains('open')).toBe(false);
  });
});
