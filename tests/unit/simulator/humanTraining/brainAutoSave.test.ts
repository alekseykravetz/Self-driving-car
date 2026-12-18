import { describe, it, expect } from 'vitest';
import {
  BrainAutoSave,
  HUMAN_TRAINED_CAR_KEY,
} from '../../../../ts/simulator/humanTraining/brainAutoSave.js';
import type { CarInfo } from '../../../../ts/car/car.js';

/** Minimal stand-in; the saver only serializes whatever the provider returns. */
function info(name: string): CarInfo {
  return { name, brain: { levels: [name] } } as unknown as CarInfo;
}

/** Fake storage + callbacks sharing one event log, so ordering is observable. */
function setup(initial: CarInfo | null = info('car')) {
  const events: string[] = [];
  const writes: { key: string; value: string }[] = [];
  const state = { info: initial, lookups: 0 };
  const saver = new BrainAutoSave({
    getCarInfo: () => {
      state.lookups++;
      return state.info;
    },
    storage: {
      setItem: (key, value) => {
        events.push('write');
        writes.push({ key, value });
      },
    },
    onSaved: () => events.push('saved'),
  });
  const tick = (n: number): void => {
    for (let i = 0; i < n; i++) saver.tick();
  };
  return { saver, events, writes, state, tick };
}

describe('BrainAutoSave', () => {
  it('uses the humanTrainedCar key', () => {
    expect(HUMAN_TRAINED_CAR_KEY).toBe('humanTrainedCar');
  });

  describe('saveNow', () => {
    it('writes the car as JSON under the key, then reports saved', () => {
      const { saver, events, writes } = setup(info('alpha'));

      saver.saveNow();

      expect(writes).toEqual([
        { key: 'humanTrainedCar', value: JSON.stringify(info('alpha')) },
      ]);
      expect(events).toEqual(['write', 'saved']);
    });

    it('does nothing when there is no car', () => {
      const { saver, events, writes } = setup(null);

      saver.saveNow();

      expect(writes).toEqual([]);
      expect(events).toEqual([]);
    });

    it('saves again even when the car has not changed', () => {
      const { saver, writes, events } = setup();

      saver.saveNow();
      saver.saveNow();
      saver.saveNow();

      expect(writes.length).toBe(3);
      expect(new Set(writes.map((w) => w.value)).size).toBe(1);
      expect(events).toEqual([
        'write',
        'saved',
        'write',
        'saved',
        'write',
        'saved',
      ]);
    });

    it('does not look the car up until asked to save', () => {
      const { saver, state } = setup();
      expect(state.lookups).toBe(0);

      saver.saveNow();

      expect(state.lookups).toBe(1);
    });

    it('saves whichever car is current at save time', () => {
      const { saver, writes, state } = setup(info('first'));
      saver.saveNow();

      state.info = info('replacement');
      saver.saveNow();

      expect(writes.map((w) => JSON.parse(w.value).name)).toEqual([
        'first',
        'replacement',
      ]);
    });
  });

  describe('tick cadence', () => {
    it('does not save during the first 59 ticks', () => {
      const { writes, tick, state } = setup();

      tick(59);

      expect(writes.length).toBe(0);
      expect(state.lookups).toBe(0);
    });

    it('saves on the 60th tick', () => {
      const { writes, events, tick } = setup();

      tick(60);

      expect(writes.length).toBe(1);
      expect(events).toEqual(['write', 'saved']);
    });

    it('does not save again on the 61st tick', () => {
      const { writes, tick } = setup();

      tick(61);

      expect(writes.length).toBe(1);
    });

    it('saves every 60 ticks (119 → 1 save, 120 → 2 saves)', () => {
      const { writes, tick } = setup();

      tick(119);
      expect(writes.length).toBe(1);

      tick(1);
      expect(writes.length).toBe(2);

      tick(60 * 8);
      expect(writes.length).toBe(10);
    });

    it('restarts the count after a periodic tick with no car', () => {
      const { writes, tick, state } = setup(null);

      tick(60); // 60th tick fires with no car: nothing written, count restarts
      state.info = info('late');
      tick(59);
      expect(writes.length).toBe(0);

      tick(1);
      expect(writes.length).toBe(1);
    });

    it('saves the replacement car on the next periodic save', () => {
      const { writes, tick, state } = setup(info('first'));
      tick(60);

      state.info = info('second');
      tick(60);

      expect(writes.map((w) => JSON.parse(w.value).name)).toEqual([
        'first',
        'second',
      ]);
    });
  });

  describe('refused write (quota exceeded / storage blocked)', () => {
    function setupFailing() {
      const state = { fail: true, writes: 0 };
      const events: string[] = [];
      const saver = new BrainAutoSave({
        getCarInfo: () => info('car'),
        storage: {
          setItem: () => {
            if (state.fail) throw new Error('QuotaExceededError');
            state.writes++;
          },
        },
        onSaved: () => events.push('saved'),
        onSaveFailed: (error) =>
          events.push(`failed:${(error as Error).message}`),
      });
      return { saver, state, events };
    }

    it('saveNow reports the failure instead of throwing', () => {
      const { saver, events } = setupFailing();

      expect(saver.saveNow()).toBe(false);
      expect(events).toEqual(['failed:QuotaExceededError']);
    });

    it('tick never throws into the frame loop and keeps its cadence', () => {
      const { saver, events } = setupFailing();

      expect(() => {
        for (let i = 0; i < 120; i++) saver.tick();
      }).not.toThrow();
      expect(events).toEqual([
        'failed:QuotaExceededError',
        'failed:QuotaExceededError',
      ]);
    });

    it('saves again once storage accepts writes', () => {
      const { saver, state, events } = setupFailing();
      saver.saveNow();

      state.fail = false;
      expect(saver.saveNow()).toBe(true);
      expect(state.writes).toBe(1);
      expect(events).toEqual(['failed:QuotaExceededError', 'saved']);
    });

    it('does not need an onSaveFailed callback', () => {
      const saver = new BrainAutoSave({
        getCarInfo: () => info('car'),
        storage: {
          setItem: () => {
            throw new Error('blocked');
          },
        },
        onSaved: () => {},
      });

      expect(saver.saveNow()).toBe(false);
    });
  });

  describe('saveNow result', () => {
    it('is true after a write and false when there is no car', () => {
      expect(setup().saver.saveNow()).toBe(true);
      expect(setup(null).saver.saveNow()).toBe(false);
    });
  });

  describe('immediate save and cadence', () => {
    it('an immediate save does not restart the periodic count', () => {
      const { saver, writes, tick } = setup();
      tick(59);

      saver.saveNow();
      expect(writes.length).toBe(1);

      // Tick 60 still triggers the periodic save right away.
      tick(1);
      expect(writes.length).toBe(2);
    });

    it('immediate saves do not count as ticks', () => {
      const { saver, writes, tick } = setup();
      for (let i = 0; i < 100; i++) saver.saveNow();
      expect(writes.length).toBe(100);

      tick(59);
      expect(writes.length).toBe(100);
      tick(1);
      expect(writes.length).toBe(101);
    });
  });
});
