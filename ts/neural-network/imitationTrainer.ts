import type { RandomSource } from '../math/utils.js';
import type { NeuralNetwork } from './network.js';

/** One remembered moment: what the sensors showed and what the keys were. */
export interface TrainingExample {
  inputs: number[];
  /** Wanted output per output neuron, 0 or 1. */
  targets: number[];
}

/**
 * The brain's weights are multiplied by this to start training from them. A
 * step neuron decides the same at any scale, but its training slope does not:
 * at the saved [-1, 1] scale the slope is too flat to learn quickly.
 */
const START_SCALE = 2;
/** Steepness of the sigmoid whose slope stands in for the step's. */
const STEP_SLOPE = 2;
const WEIGHT_DECAY = 1e-4;
const MOMENTUM = 0.9;
const VARIANCE_MOMENTUM = 0.999;
const EPSILON = 1e-8;
/**
 * The network gets the running average of the trained weights (over about
 * 1 / (1 - AVERAGING) batches), not the latest ones. Every batch pushes a step
 * neuron's threshold a little; the average drives the same from one second to
 * the next, the latest weights do not.
 */
const AVERAGING = 0.998;

const sigmoid = (z: number): number => 1 / (1 + Math.exp(-z));

/** A block of parameters with its gradient and the two Adam averages. */
class Parameters {
  value: Float64Array;
  gradient: Float64Array;
  /** Running average of `value`; what the network drives with. */
  average: Float64Array;
  #mean: Float64Array;
  #variance: Float64Array;

  constructor(size: number) {
    this.value = new Float64Array(size);
    this.gradient = new Float64Array(size);
    this.average = new Float64Array(size);
    this.#mean = new Float64Array(size);
    this.#variance = new Float64Array(size);
  }

  /** One Adam step along the gradient averaged over `count` examples. */
  step(rate: number, count: number, decay: number, time: number): void {
    const meanFix = 1 - MOMENTUM ** time;
    const varianceFix = 1 - VARIANCE_MOMENTUM ** time;
    // A short memory at first, so that the start weights fade quickly.
    const keep = Math.min(AVERAGING, time / (time + 10));
    for (let i = 0; i < this.value.length; i++) {
      const g = this.gradient[i] / count + decay * this.value[i];
      this.#mean[i] = MOMENTUM * this.#mean[i] + (1 - MOMENTUM) * g;
      this.#variance[i] =
        VARIANCE_MOMENTUM * this.#variance[i] + (1 - VARIANCE_MOMENTUM) * g * g;
      this.value[i] -=
        (rate * (this.#mean[i] / meanFix)) /
        (Math.sqrt(this.#variance[i] / varianceFix) + EPSILON);
      this.average[i] = keep * this.average[i] + (1 - keep) * this.value[i];
      this.gradient[i] = 0;
    }
  }
}

/** Training copy of one level; `weights` is row-major, input × output. */
interface TrainingLevel {
  inputCount: number;
  outputCount: number;
  weights: Parameters;
  biases: Parameters;
  sums: Float64Array;
  outputs: Float64Array;
  deltas: Float64Array;
}

/**
 * Teaches a {@link NeuralNetwork} to repeat examples (backpropagation).
 *
 * It keeps its own copy of the weights at full scale and writes them back into
 * the network after every batch, each neuron divided by its largest weight. A
 * step neuron fires on `Σ w·x > bias`, which that division does not change, so
 * the network drives exactly as trained and its weights stay in [-1, 1] — the
 * range of the genetic cars, the visualizer and the saved files — without ever
 * clamping them during training. Clamping loses what was learned.
 *
 * Hidden neurons use the real step in the forward pass and a sigmoid's slope in
 * the backward pass (straight-through estimator), so training sees the same
 * network that drives.
 */
export class ImitationTrainer {
  readonly network: NeuralNetwork;
  #levels: TrainingLevel[];
  #time = 0;

  constructor(network: NeuralNetwork) {
    this.network = network;
    this.#levels = network.levels.map((level) => {
      const inputCount = level.weights.length;
      const outputCount = level.biases.length;
      const weights = new Parameters(inputCount * outputCount);
      const biases = new Parameters(outputCount);
      for (let i = 0; i < outputCount; i++) {
        biases.value[i] = level.biases[i] * START_SCALE;
        for (let j = 0; j < inputCount; j++) {
          weights.value[j * outputCount + i] =
            level.weights[j][i] * START_SCALE;
        }
      }
      weights.average.set(weights.value);
      biases.average.set(biases.value);
      return {
        inputCount,
        outputCount,
        weights,
        biases,
        sums: new Float64Array(outputCount),
        outputs: new Float64Array(outputCount),
        deltas: new Float64Array(outputCount),
      };
    });
  }

  /**
   * Learn from `batchCount` batches of `batchSize` examples from `pick`, each
   * input shifted by up to ±`noise`, then update the network. Returns whether
   * the network changed.
   */
  train(
    pick: () => TrainingExample,
    options: {
      rate: number;
      batchCount: number;
      batchSize: number;
      noise: number;
      rng: RandomSource;
    },
  ): boolean {
    const { rate, batchCount, batchSize, noise, rng } = options;
    if (!Number.isFinite(rate) || rate <= 0) return false;
    if (this.#levels.length === 0) return false;
    const inputs = new Float64Array(this.#levels[0].inputCount);
    for (let b = 0; b < batchCount; b++) {
      for (let n = 0; n < batchSize; n++) {
        const example = pick();
        for (let j = 0; j < inputs.length; j++) {
          inputs[j] = (example.inputs[j] ?? 0) + (rng() * 2 - 1) * noise;
        }
        this.#forward(inputs);
        this.#backward(inputs, example.targets);
      }
      this.#time++;
      for (const level of this.#levels) {
        level.weights.step(rate, batchSize, WEIGHT_DECAY, this.#time);
        level.biases.step(rate, batchSize, 0, this.#time);
      }
    }
    return this.#writeBack();
  }

  #forward(inputs: Float64Array): void {
    let values = inputs;
    const last = this.#levels.length - 1;
    for (let k = 0; k <= last; k++) {
      const level = this.#levels[k];
      const weights = level.weights.value;
      for (let i = 0; i < level.outputCount; i++) {
        let sum = -level.biases.value[i];
        for (let j = 0; j < level.inputCount; j++) {
          sum += weights[j * level.outputCount + i] * values[j];
        }
        level.sums[i] = sum;
        level.outputs[i] = k === last ? sigmoid(sum) : sum > 0 ? 1 : 0;
      }
      values = level.outputs;
    }
  }

  #backward(inputs: Float64Array, targets: number[]): void {
    const last = this.#levels.length - 1;
    for (let k = last; k >= 0; k--) {
      const level = this.#levels[k];
      const { deltas, outputCount } = level;
      if (k === last) {
        // Sigmoid with cross-entropy: the error is the output's own slope.
        for (let i = 0; i < outputCount; i++) {
          deltas[i] = level.outputs[i] - (targets[i] ?? 0);
        }
      } else {
        const next = this.#levels[k + 1];
        for (let i = 0; i < outputCount; i++) {
          let sum = 0;
          for (let n = 0; n < next.outputCount; n++) {
            sum +=
              next.weights.value[i * next.outputCount + n] * next.deltas[n];
          }
          const p = sigmoid(STEP_SLOPE * level.sums[i]);
          deltas[i] = sum * STEP_SLOPE * p * (1 - p);
        }
      }
      const values = k === 0 ? inputs : this.#levels[k - 1].outputs;
      for (let i = 0; i < outputCount; i++) {
        level.biases.gradient[i] -= deltas[i];
        for (let j = 0; j < level.inputCount; j++) {
          level.weights.gradient[j * outputCount + i] += deltas[i] * values[j];
        }
      }
    }
  }

  /** Copy the weights into the network, each neuron scaled into [-1, 1]. */
  #writeBack(): boolean {
    let changed = false;
    this.#levels.forEach((level, k) => {
      const { inputCount, outputCount } = level;
      const target = this.network.levels[k];
      for (let i = 0; i < outputCount; i++) {
        const bias = level.biases.average[i];
        let largest = Math.abs(bias);
        for (let j = 0; j < inputCount; j++) {
          largest = Math.max(
            largest,
            Math.abs(level.weights.average[j * outputCount + i]),
          );
        }
        // A NaN input would end here: keep the last good weights.
        if (!Number.isFinite(largest) || largest === 0) continue;
        if (target.biases[i] !== bias / largest) changed = true;
        target.biases[i] = bias / largest;
        for (let j = 0; j < inputCount; j++) {
          const weight = level.weights.average[j * outputCount + i] / largest;
          if (target.weights[j][i] !== weight) changed = true;
          target.weights[j][i] = weight;
        }
      }
    });
    return changed;
  }
}
