import { describe, expect, it } from 'vitest';
import {
  ImitationTrainer,
  type TrainingExample,
} from '../../../ts/neural-network/imitationTrainer.js';
import { NeuralNetwork } from '../../../ts/neural-network/network.js';
import { mulberry32 } from '../../../ts/math/utils.js';

/** Left when the left side is closer, right when the right side is. */
function example(left: number, right: number): TrainingExample {
  return {
    inputs: [left, right],
    targets: [1, right > left ? 1 : 0, left > right ? 1 : 0],
  };
}

function trained(seed: number, batchCount = 1500): NeuralNetwork {
  const rng = mulberry32(seed);
  const network = new NeuralNetwork([2, 8, 3], rng);
  new ImitationTrainer(network).train(() => example(rng(), rng()), {
    rate: 0.01,
    batchCount,
    batchSize: 32,
    noise: 0,
    rng,
  });
  return network;
}

function agreement(network: NeuralNetwork): number {
  const rng = mulberry32(99);
  let right = 0;
  for (let i = 0; i < 500; i++) {
    const { inputs, targets } = example(rng(), rng());
    const outputs = NeuralNetwork.feedForward(inputs, network);
    if (targets.every((t, k) => t === outputs[k])) right++;
  }
  return right / 500;
}

describe('ImitationTrainer', () => {
  it('teaches a step network a rule it did not know', () => {
    for (const seed of [1, 2, 3]) {
      expect(agreement(trained(seed)), `seed ${seed}`).toBeGreaterThan(0.85);
    }
  });

  it('keeps every weight and bias in [-1, 1]', () => {
    for (const level of trained(1).levels) {
      const values = [...level.biases, ...level.weights.flat()];
      expect(Math.max(...values.map(Math.abs))).toBeLessThanOrEqual(1);
    }
  });

  it('goes on from the weights the network has', () => {
    const network = trained(1);
    const before = agreement(network);
    const rng = mulberry32(5);
    new ImitationTrainer(network).train(() => example(rng(), rng()), {
      rate: 0.001,
      batchCount: 1,
      batchSize: 32,
      noise: 0,
      rng,
    });
    expect(agreement(network)).toBeGreaterThan(before - 0.05);
  });

  it('is repeatable with the same random source', () => {
    expect(JSON.stringify(trained(4, 50))).toBe(JSON.stringify(trained(4, 50)));
  });

  it('changes nothing at rate 0 or NaN', () => {
    for (const rate of [0, NaN]) {
      const network = new NeuralNetwork([2, 3], mulberry32(1));
      const before = JSON.stringify(network);
      const changed = new ImitationTrainer(network).train(
        () => ({ inputs: [1, 0], targets: [1, 0, 0] }),
        { rate, batchCount: 1, batchSize: 1, noise: 0, rng: Math.random },
      );
      expect(changed).toBe(false);
      expect(JSON.stringify(network)).toBe(before);
    }
  });
});
