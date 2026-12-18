import { describe, it, expect } from 'vitest';
import {
  AccuracyTracker,
  ACCURACY_WINDOW_SIZE,
  type AccuracySample,
} from '../../../../ts/simulator/humanTraining/accuracyTracker.js';
import type { ControlSnapshot } from '../../../../ts/car/brain/carLearningManager.js';

const NONE: ControlSnapshot = {
  forward: false,
  left: false,
  right: false,
  reverse: false,
};

function controls(partial: Partial<ControlSnapshot> = {}): ControlSnapshot {
  return { ...NONE, ...partial };
}

function sample(
  human: Partial<ControlSnapshot>,
  brain: Partial<ControlSnapshot>,
  damaged = false,
): AccuracySample {
  return { damaged, human: controls(human), brain: controls(brain) };
}

/** A driving frame where the brain agrees on every channel. */
const AGREE = sample({ forward: true }, { forward: true });
/** A driving frame where the brain disagrees on every channel. */
const DISAGREE = sample(
  { forward: true },
  { left: true, right: true, reverse: true },
);

describe('AccuracyTracker', () => {
  it('uses a 120-sample window', () => {
    expect(ACCURACY_WINDOW_SIZE).toBe(120);
  });

  it('starts with an all-null current match', () => {
    expect(new AccuracyTracker().currentMatch).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });

  describe('active frame', () => {
    it('compares per channel in forward, left, right, reverse order', () => {
      const tracker = new AccuracyTracker();

      const update = tracker.update(
        sample({ forward: true, left: true }, { forward: true, reverse: true }),
      );

      // forward agrees, left differs, right agrees (both off), reverse differs.
      expect(update?.match).toEqual([true, false, true, false]);
      expect(tracker.currentMatch).toEqual([true, false, true, false]);
      expect(update?.pct).toBe(50);
      expect(update?.perChannel).toEqual([100, 0, 100, 0]);
    });

    it('counts a channel as matching when both sides leave it off', () => {
      const update = new AccuracyTracker().update(AGREE);

      expect(update).toEqual({
        match: [true, true, true, true],
        pct: 100,
        perChannel: [100, 100, 100, 100],
      });
    });

    it('accumulates overall and per-channel percentages over samples', () => {
      const tracker = new AccuracyTracker();
      tracker.update(AGREE);
      tracker.update(AGREE);
      tracker.update(AGREE);

      // Only the left channel disagrees in the 4th sample.
      const update = tracker.update(
        sample({ forward: true }, { forward: true, left: true }),
      );

      expect(update?.perChannel).toEqual([100, 75, 100, 100]);
      expect(update?.pct).toBe(94); // 15 of 16 = 93.75 → 94
    });

    it('rounds percentages with Math.round', () => {
      const tracker = new AccuracyTracker();
      tracker.update(AGREE);
      tracker.update(AGREE);

      // Third sample: forward disagrees → forward channel 2/3 = 66.67 → 67,
      // overall 11/12 = 91.67 → 92.
      const update = tracker.update(
        sample({ forward: true, left: true }, { left: true }),
      );

      expect(update?.perChannel).toEqual([67, 100, 100, 100]);
      expect(update?.pct).toBe(92);

      // One more forward miss: 2/4 = 50 exactly, overall 14/16 = 87.5 → 88.
      const next = tracker.update(
        sample({ forward: true, left: true }, { left: true }),
      );
      expect(next?.perChannel[0]).toBe(50);
      expect(next?.pct).toBe(88);
    });
  });

  describe('rolling window', () => {
    it('keeps exactly the last 120 samples, evicting the oldest', () => {
      const tracker = new AccuracyTracker();
      tracker.update(DISAGREE);
      let update = null;
      for (let i = 0; i < ACCURACY_WINDOW_SIZE - 1; i++) {
        update = tracker.update(AGREE);
      }
      // Window full: 1 disagreeing + 119 agreeing samples.
      // DISAGREE misses all four channels → (119 * 4) / 480 = 99.17 → 99.
      expect(update?.pct).toBe(99);
      expect(update?.perChannel).toEqual([99, 99, 99, 99]);

      // The 121st sample pushes the disagreeing one out.
      update = tracker.update(AGREE);
      expect(update?.pct).toBe(100);
      expect(update?.perChannel).toEqual([100, 100, 100, 100]);
    });

    it('evicts one sample per new sample once full', () => {
      const tracker = new AccuracyTracker();
      for (let i = 0; i < ACCURACY_WINDOW_SIZE; i++) tracker.update(AGREE);

      // Each disagreeing sample replaces one agreeing sample.
      expect(tracker.update(DISAGREE)?.pct).toBe(99); // 119/120
      expect(tracker.update(DISAGREE)?.pct).toBe(98); // 118/120
      for (let i = 0; i < ACCURACY_WINDOW_SIZE - 2; i++) {
        tracker.update(DISAGREE);
      }
      expect(tracker.update(DISAGREE)?.pct).toBe(0);
    });
  });

  describe('idle frame (no human keys held)', () => {
    it('returns null and nulls the current match', () => {
      const tracker = new AccuracyTracker();
      tracker.update(AGREE);

      const update = tracker.update(sample({}, { forward: true }));

      expect(update).toBeNull();
      expect(tracker.currentMatch).toEqual([null, null, null, null]);
    });

    it('neither adds a sample nor clears history', () => {
      const tracker = new AccuracyTracker();
      tracker.update(AGREE);
      tracker.update(DISAGREE);

      for (let i = 0; i < 500; i++)
        tracker.update(sample({}, { forward: true }));

      // Still exactly the two earlier samples plus this one: 8 of 12 → 67.
      expect(tracker.update(AGREE)?.pct).toBe(67);
    });

    it('does not count toward the 120-sample limit', () => {
      const tracker = new AccuracyTracker();
      tracker.update(DISAGREE);
      for (let i = 0; i < 1000; i++) tracker.update(sample({}, {}));
      let update = null;
      for (let i = 0; i < ACCURACY_WINDOW_SIZE - 1; i++) {
        update = tracker.update(AGREE);
      }

      // The disagreeing sample is still inside the window.
      expect(update?.pct).toBe(99);
    });

    it('treats any single held key as driving', () => {
      for (const key of ['forward', 'left', 'right', 'reverse'] as const) {
        expect(
          new AccuracyTracker().update(sample({ [key]: true }, {})),
        ).not.toBeNull();
      }
    });
  });

  describe('resetWindow', () => {
    it('clears history so the next sample starts fresh', () => {
      const tracker = new AccuracyTracker();
      for (let i = 0; i < 50; i++) tracker.update(DISAGREE);

      tracker.resetWindow();

      expect(tracker.update(AGREE)?.pct).toBe(100);
    });

    it('leaves the current match untouched', () => {
      const tracker = new AccuracyTracker();
      tracker.update(sample({ forward: true }, { left: true }));
      const before = tracker.currentMatch;

      tracker.resetWindow();

      expect(tracker.currentMatch).toBe(before);
      expect(tracker.currentMatch).toEqual([false, false, true, true]);
    });
  });

  describe('damaged frame', () => {
    it('returns an explicit all-null update', () => {
      const tracker = new AccuracyTracker();
      tracker.update(AGREE);

      const update = tracker.update(
        sample({ forward: true }, { forward: true }, true),
      );

      expect(update).toEqual({
        match: [null, null, null, null],
        pct: null,
        perChannel: [null, null, null, null],
      });
      expect(tracker.currentMatch).toEqual([null, null, null, null]);
    });

    it('clears history', () => {
      const tracker = new AccuracyTracker();
      for (let i = 0; i < 30; i++) tracker.update(DISAGREE);

      tracker.update(sample({}, {}, true));

      expect(tracker.update(AGREE)?.pct).toBe(100);
    });

    it('wins over the idle check', () => {
      const update = new AccuracyTracker().update(sample({}, {}, true));

      expect(update).not.toBeNull();
      expect(update?.pct).toBeNull();
    });
  });
});
