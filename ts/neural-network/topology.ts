import type { NeuralNetwork } from './network.js';

/**
 * Hidden-layer sizes of a stored brain, or `null` when there is no brain or
 * it has no hidden layer. A `.car` file written before `hiddenLayers` existed
 * carries only the brain, so the topology has to be read back from it.
 */
export function inferHiddenLayers(brain?: unknown): number[] | null {
  const nn = brain as NeuralNetwork | undefined;
  if (!nn || nn.levels.length < 2) return null;
  return nn.levels.slice(0, -1).map((l) => l.outputs.length);
}
