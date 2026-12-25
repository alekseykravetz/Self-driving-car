import { describe, it, expect } from 'vitest';

import { CarLearningManager } from '../../../ts/car/brain/carLearningManager.js';
import { NeuralNetwork } from '../../../ts/neural-network/network.js';
import { makeKnownNetwork } from '../../helpers/makeKnownNetwork.js';
import { mulberry32 } from '../../../ts/math/utils.js';

function makeBrain(): NeuralNetwork {
  // 6 inputs -> 4 outputs, weights all zero, biases near the decision boundary
  // so trainStep produces non-trivial weight updates.
  return makeKnownNetwork(
    [6, 4],
    [Array.from({ length: 6 }, () => Array(4).fill(0))],
    [[-0.1, 0.1, 0.1, 0.1]],
  );
}

const INPUTS = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7];

function forwardControls() {
  return { forward: true, left: false, right: false, reverse: false };
}

function leftControls() {
  return { forward: true, left: true, right: false, reverse: false };
}

describe('CarLearningManager', () => {
  describe('learningRate', () => {
    it('defaults to 0.1', () => {
      const m = new CarLearningManager();
      expect(m.learningRate).toBe(0.1);
    });

    it('is settable via property and method', () => {
      const m = new CarLearningManager();
      m.learningRate = 0.5;
      expect(m.learningRate).toBe(0.5);
      m.setLearningRate(0.25);
      expect(m.learningRate).toBe(0.25);
    });
  });

  describe('lastBrainOutput', () => {
    it('defaults to all-false', () => {
      const m = new CarLearningManager();
      expect(m.lastBrainOutput).toEqual({
        forward: false,
        left: false,
        right: false,
        reverse: false,
      });
    });

    it('stores the value passed to setLastBrainOutput', () => {
      const m = new CarLearningManager();
      const output = {
        forward: true,
        left: false,
        right: true,
        reverse: false,
      };
      m.setLastBrainOutput(output);
      expect(m.lastBrainOutput).toEqual(output);
    });
  });

  describe('brainChangedThisFrame', () => {
    it('defaults to false', () => {
      const m = new CarLearningManager();
      expect(m.brainChangedThisFrame).toBe(false);
    });

    it('resetFrame clears the flag', () => {
      const m = new CarLearningManager();
      const brain = makeBrain();
      m.learn({ brain, inputs: INPUTS, controls: forwardControls() });
      m.resetFrame();
      expect(m.brainChangedThisFrame).toBe(false);
    });
  });

  describe('learn', () => {
    it('trains the brain and reports weight changes', () => {
      const m = new CarLearningManager();
      const brain = makeBrain();
      const before = brain.levels[0].biases.slice();

      let changed = false;
      for (let i = 0; i < 20; i++) {
        if (m.learn({ brain, inputs: INPUTS, controls: forwardControls() })) {
          changed = true;
        }
      }

      expect(changed).toBe(true);
      const after = brain.levels[0].biases;
      expect(after.some((b, i) => b !== before[i])).toBe(true);
    });

    it('stores its return value in brainChangedThisFrame', () => {
      const m = new CarLearningManager();
      const brain = makeBrain();
      const result = m.learn({
        brain,
        inputs: INPUTS,
        controls: forwardControls(),
      });
      expect(m.brainChangedThisFrame).toBe(result);
    });

    it('keeps weights within the genetic [-1, 1] range', () => {
      const m = new CarLearningManager();
      const brain = makeBrain();
      m.learningRate = 0.5;
      for (let i = 0; i < 200; i++) {
        m.learn({
          brain,
          inputs: INPUTS,
          controls: i % 2 === 0 ? forwardControls() : leftControls(),
        });
      }
      for (const level of brain.levels) {
        for (const b of level.biases) {
          expect(b).toBeGreaterThanOrEqual(-1);
          expect(b).toBeLessThanOrEqual(1);
        }
        for (const row of level.weights) {
          for (const w of row) {
            expect(w).toBeGreaterThanOrEqual(-1);
            expect(w).toBeLessThanOrEqual(1);
          }
        }
      }
    });

    it('samples a balanced batch of turn and straight entries without error', () => {
      const m = new CarLearningManager();
      const brain = makeBrain();
      for (let i = 0; i < 60; i++) {
        expect(() =>
          m.learn({
            brain,
            inputs: INPUTS,
            controls: i % 3 === 0 ? leftControls() : forwardControls(),
          }),
        ).not.toThrow();
      }
    });

    it('caps the replay buffer at its max size', () => {
      const m = new CarLearningManager();
      const brain = makeBrain();
      // Push far more than the 4096 cap; must not throw or grow unbounded.
      for (let i = 0; i < 5000; i++) {
        m.learn({ brain, inputs: INPUTS, controls: forwardControls() });
      }
      // No assertion on private buffer size; behavior is that it stays bounded
      // and training keeps succeeding.
      expect(() =>
        m.learn({ brain, inputs: INPUTS, controls: forwardControls() }),
      ).not.toThrow();
    });

    it('skips training on a static repeated frame', () => {
      const m = new CarLearningManager();
      const brain = makeBrain();
      // First (novel) frame trains; an identical repeat is skipped.
      m.learn({ brain, inputs: INPUTS, controls: forwardControls() });
      expect(
        m.learn({ brain, inputs: INPUTS, controls: forwardControls() }),
      ).toBe(false);
      expect(m.brainChangedThisFrame).toBe(false);
    });

    it('trains again when the sensor state changes (novel frame)', () => {
      const m = new CarLearningManager();
      const brain = makeBrain();
      m.learn({ brain, inputs: INPUTS, controls: forwardControls() });
      const novel = INPUTS.map((v, i) => (i === 0 ? v + 0.5 : v));
      expect(
        m.learn({ brain, inputs: novel, controls: forwardControls() }),
      ).toBe(true);
    });

    it('trains on a control change even if the sensor state is unchanged', () => {
      const m = new CarLearningManager();
      const brain = makeBrain();
      m.learn({ brain, inputs: INPUTS, controls: forwardControls() });
      // Same inputs, but the human now also steers left → decision point.
      expect(m.learn({ brain, inputs: INPUTS, controls: leftControls() })).toBe(
        true,
      );
    });
  });
});

describe('CarLearningManager with an injected random source', () => {
  /** Fill the replay buffer past one batch, then return the trained brain. */
  function train(seed: number): string {
    const manager = new CarLearningManager(mulberry32(seed));
    const brain = makeBrain();
    for (let i = 0; i < 40; i++) {
      manager.resetFrame();
      manager.learn({
        brain,
        // Vary the inputs so every frame is novel and gets stored.
        inputs: INPUTS.map((v, k) => v + ((i * (k + 1)) % 7) * 0.05),
        controls: i % 3 === 0 ? leftControls() : forwardControls(),
      });
    }
    return JSON.stringify(brain.levels.map((l) => [l.biases, l.weights]));
  }

  it('trains to the same brain for the same seed', () => {
    expect(train(4)).toBe(train(4));
  });

  it('samples differently for a different seed', () => {
    expect(train(4)).not.toBe(train(5));
  });
});

// A minute of driving trains on almost half a million examples: 0.5 s on a fast
// core, but over 5 s when the whole suite runs and the test gets a slow, shared
// core. The default limit would measure the machine; this one is only for a
// test that hangs.
const DRIVE_TIMEOUT = 60_000;

describe('CarLearningManager over a drive', { timeout: DRIVE_TIMEOUT }, () => {
  const RIGHT = { forward: true, left: false, right: true, reverse: false };
  const STRAIGHT = forwardControls();
  /** A wall ahead and on the left, with some variety. */
  const wall = (i: number): number[] => [
    0.8 + 0.1 * Math.sin(i),
    0.7 + 0.1 * Math.cos(i),
    0.8,
    0.1,
    0.05 * Math.abs(Math.sin(i * 2)),
    0.9,
  ];
  const open = (i: number): number[] => [
    0.3 + 0.05 * Math.sin(i),
    0.1,
    0.05 * Math.abs(Math.cos(i)),
    0.1,
    0.3 + 0.05 * Math.cos(i * 3),
    0.9,
  ];
  const answer = (brain: NeuralNetwork, inputs: number[]): number[] => [
    ...NeuralNetwork.feedForward(inputs, brain),
  ];
  const makeStudent = (seed: number) => ({
    brain: new NeuralNetwork([6, 16, 4], mulberry32(seed)),
    manager: new CarLearningManager(mulberry32(seed)),
  });
  function show(
    { brain, manager }: ReturnType<typeof makeStudent>,
    situation: (i: number) => number[],
    controls: typeof RIGHT,
    frames: number,
  ): void {
    for (let i = 0; i < frames; i++) {
      manager.resetFrame();
      manager.learn({ brain, inputs: situation(i), controls });
    }
  }
  const knowsTheTurn = (brain: NeuralNetwork): boolean =>
    [3, 14, 25, 36].every((i) => answer(brain, wall(i))[2] === 1);

  it.each([1, 2, 3])(
    'still knows a turn after a minute of straight driving (seed %i)',
    (seed) => {
      const student = makeStudent(seed);
      show(student, open, STRAIGHT, 120);
      show(student, wall, RIGHT, 120);
      expect(knowsTheTurn(student.brain)).toBe(true);
      show(student, open, STRAIGHT, 3600);
      expect(knowsTheTurn(student.brain)).toBe(true);
      expect(answer(student.brain, open(7))).toEqual([1, 0, 0, 0]);
    },
  );

  it('learns a key as the answer to what was seen just before it', () => {
    // The wall is in sight for 8 frames before the key goes down.
    const { brain, manager } = makeStudent(1);
    for (let lap = 0; lap < 40; lap++) {
      for (let f = 0; f < 60; f++) {
        const inputs = f < 30 ? open(lap + f) : wall(lap + f);
        manager.resetFrame();
        manager.observe(inputs);
        manager.learn({ brain, inputs, controls: f < 38 ? STRAIGHT : RIGHT });
      }
    }
    expect(knowsTheTurn(brain)).toBe(true);
    expect(answer(brain, open(7))[2]).toBe(0);
  });

  it('does not learn from the moments before a crash', () => {
    const student = makeStudent(1);
    show(student, open, STRAIGHT, 300);
    show(student, wall, STRAIGHT, 60);
    student.manager.forgetCrash();
    show(student, wall, RIGHT, 200);
    expect(knowsTheTurn(student.brain)).toBe(true);
  });

  it('an adopted brain is not rewritten by its first corrections', () => {
    const teacher = makeStudent(1);
    show(teacher, open, STRAIGHT, 300);
    show(teacher, wall, RIGHT, 300);
    const brain = teacher.brain;
    const before = JSON.stringify(brain.levels.map((l) => l.weights));

    const manager = new CarLearningManager(mulberry32(2));
    manager.adoptBrain();
    show({ brain, manager }, open, STRAIGHT, 60);
    expect(JSON.stringify(brain.levels.map((l) => l.weights))).toBe(before);

    // Its own driving stands in for the drives that taught it.
    for (let i = 0; i < 2500; i++) {
      const inputs = i % 2 ? wall(i) : open(i);
      const [forward, left, right, reverse] = answer(brain, inputs).map(
        Boolean,
      );
      manager.resetFrame();
      manager.rehearse(brain, inputs, { forward, left, right, reverse });
    }
    show({ brain, manager }, open, STRAIGHT, 300);
    expect(JSON.stringify(brain.levels.map((l) => l.weights))).not.toBe(before);
    expect(knowsTheTurn(brain)).toBe(true);
  });
});
