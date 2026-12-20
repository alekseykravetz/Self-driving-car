import { describe, it, expect } from 'vitest';
import { inferHiddenLayers } from '../../../ts/neural-network/topology.js';
import { NeuralNetwork } from '../../../ts/neural-network/network.js';

// Moved from poolManager.test.ts together with the function.
describe('inferHiddenLayers', () => {
  it('extracts correct layer sizes', () => {
    const brain = new NeuralNetwork([6, 6, 4]);
    expect(inferHiddenLayers(brain)).toEqual([6]);
  });

  it('returns null for empty brain', () => {
    expect(inferHiddenLayers(null)).toBeNull();
  });

  it('returns null for insufficient levels', () => {
    const brain = new NeuralNetwork([6, 4]);
    expect(inferHiddenLayers(brain)).toBeNull();
  });

  it('lists every hidden layer of a deeper network, in order', () => {
    expect(inferHiddenLayers(new NeuralNetwork([11, 8, 6, 4]))).toEqual([8, 6]);
  });

  it('returns null when no brain is given', () => {
    expect(inferHiddenLayers()).toBeNull();
    expect(inferHiddenLayers(undefined)).toBeNull();
  });
});
