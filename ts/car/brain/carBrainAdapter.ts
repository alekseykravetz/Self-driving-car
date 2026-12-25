import type { IntersectionPoint } from '../physics/sensorRaycaster.js';
import type { RandomSource } from '../../math/utils.js';
import { NeuralNetwork } from '../../neural-network/network.js';
import {
  ImitationTrainer,
  type TrainingExample,
} from '../../neural-network/imitationTrainer.js';
import type { SensorReading } from '../sensors/sensorReading.js';

/**
 * A car's brain. The alias is the network itself, so consumers get its shape
 * without a cast; `ts/car/` still reaches the network only through this file
 * (the one sanctioned import — see `scripts/layers.mjs`). A brain read from a
 * `.car` file or from storage has the same shape (`levels` of plain arrays,
 * checked by `parseCarInfo`), so saved brains are typed `Brain` too.
 */
export type Brain = NeuralNetwork;
/** Teaches one brain to repeat examples (backpropagation). */
export type BrainTrainer = ImitationTrainer;
export type { TrainingExample };

export interface BrainControlOutput {
  forward: boolean;
  left: boolean;
  right: boolean;
  reverse: boolean;
}

export class CarBrainAdapter {
  /** A new brain with random weights drawn from `rng` (default `Math.random`). */
  static createBrain(layerCounts: number[], rng?: RandomSource): Brain {
    return new NeuralNetwork(layerCounts, rng);
  }

  static serialize(brain: Brain): Brain {
    return NeuralNetwork.clone(brain);
  }

  static deserialize(data: unknown): Brain | undefined {
    if (!data) return undefined;
    return NeuralNetwork.deserialize(data);
  }

  /**
   * Size of the neural-network input layer for a given sensor configuration.
   * State-aware sensors interleave a state reading next to each ray's distance
   * reading, so the input layer doubles the ray count (plus self-speed).
   * Legacy sensors keep the `rayCount + 1` layout.
   */
  static inputLayerSize(rayCount: number, stateAware: boolean): number {
    return stateAware ? rayCount * 2 + 1 : rayCount + 1;
  }

  static brainsCompatible(
    brain: Brain | null | undefined,
    rayCount: number,
    stateAware: boolean,
  ): boolean {
    if (!brain) return false;
    if (!brain.levels || brain.levels.length === 0) return false;
    const expectedInput = CarBrainAdapter.inputLayerSize(rayCount, stateAware);
    return brain.levels[0].inputs.length === expectedInput;
  }

  /**
   * Build the input vector for the neural network from sensor readings.
   * Exposed separately so callers (e.g., replay buffer) can store the input
   * without also running inference.
   */
  static buildInput(
    readings: (IntersectionPoint | null)[],
    speed: number,
    maxSpeed: number,
    sensorReadings?: (SensorReading | null)[],
    stateAware?: boolean,
  ): number[] {
    if (stateAware && sensorReadings) {
      const offsets = new Array(sensorReadings.length * 2 + 1);
      for (let i = 0; i < sensorReadings.length; i++) {
        const sr = sensorReadings[i];
        offsets[i * 2] = sr === null ? 0 : 1 - sr.distance;
        offsets[i * 2 + 1] = sr?.state ?? 0;
      }
      offsets[offsets.length - 1] = speed / maxSpeed;
      return offsets;
    } else {
      return readings
        .map((s) => (s === null ? 0 : 1 - s.offset))
        .concat([speed / maxSpeed]);
    }
  }

  /** A trainer that goes on from the weights `brain` has now. */
  static createTrainer(brain: Brain): BrainTrainer {
    return new ImitationTrainer(brain);
  }

  static computeControls(
    readings: (IntersectionPoint | null)[],
    speed: number,
    maxSpeed: number,
    brain: Brain,
    sensorReadings?: (SensorReading | null)[],
    stateAware?: boolean,
  ): BrainControlOutput {
    const offsets = CarBrainAdapter.buildInput(
      readings,
      speed,
      maxSpeed,
      sensorReadings,
      stateAware,
    );

    const outputs = NeuralNetwork.feedForward(offsets, brain);

    return {
      forward: !!outputs[0],
      left: !!outputs[1],
      right: !!outputs[2],
      reverse: !!outputs[3],
    };
  }
}
