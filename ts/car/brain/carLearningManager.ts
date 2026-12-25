import type { RandomSource } from '../../math/utils.js';
import {
  CarBrainAdapter,
  type Brain,
  type BrainTrainer,
} from './carBrainAdapter.js';
import { DrivingMemory } from './drivingMemory.js';

export interface ControlSnapshot {
  forward: boolean;
  left: boolean;
  right: boolean;
  reverse: boolean;
}

export interface LearnArgs {
  brain: Brain;
  inputs: number[];
  controls: ControlSnapshot;
}

/** Batches trained on each recorded frame, and examples in a batch. */
const BATCHES_PER_FRAME = 4;
const BATCH_SIZE = 32;

/** The optimizer's step at learning rate 1: the panel's 0.1 gives 0.01. */
const RATE_SCALE = 0.1;
/**
 * Once this many frames are remembered the step shrinks: the first turns are
 * picked up quickly, and a brain that drives well is no longer shaken.
 */
const FINE_TUNE_AFTER = 1200;
const FINE_TUNE_RATE = 0.4;

/**
 * Sensor noise added while training, so that a state slightly off the shown
 * line still gets the driver's answer.
 */
const INPUT_NOISE = 0.03;

/**
 * Smallest change (of any input) from the last recorded frame that makes a
 * frame worth recording: a car that stands still repeats one frame. Keep it
 * small — the calm stretches of a drive teach the car to go straight.
 */
const NOVELTY = 0.002;

/**
 * A person presses a key this many frames after seeing the reason for it. The
 * key is learned as the answer to what the sensors showed back then; paired
 * with the present, every turn would be learned too late.
 */
const REACTION_FRAMES = 8;

/**
 * Frames before a crash that are forgotten (1.5 s): whatever the driver did
 * there is not an example to follow.
 */
const CRASH_FRAMES = 90;

/**
 * A brain that comes from a file has no memory of the drives that taught it,
 * and would be rewritten by its first few corrections. Its own driving stands
 * in for them: training waits for this many examples, and at most
 * MAX_OWN_EXAMPLES of them are its own.
 */
const ADOPTED_MIN_EXAMPLES = 1800;
const MAX_OWN_EXAMPLES = 3600;

function sameControls(a: ControlSnapshot, b: ControlSnapshot): boolean {
  return (
    a.forward === b.forward &&
    a.left === b.left &&
    a.right === b.right &&
    a.reverse === b.reverse
  );
}

/**
 * Teaches a car's brain to drive like the person at the keys. Every frame that
 * shows something new goes into a {@link DrivingMemory}, and the brain trains
 * on random batches of the WHOLE memory, not on the last seconds: a long drive
 * adds to what it knows instead of replacing it.
 *
 * Inert for all cars that do not learn (AI, traffic, race).
 */
export class CarLearningManager {
  #learningRate: number = 0.1;
  #lastBrainOutput: ControlSnapshot = {
    forward: false,
    left: false,
    right: false,
    reverse: false,
  };
  #brainChangedThisFrame: boolean = false;

  /** Replay sampling and input noise draw from this (default `Math.random`). */
  #rng: RandomSource;
  #memory: DrivingMemory;
  #trainer: BrainTrainer | null = null;
  #trainedBrain: Brain | null = null;
  #frame = 0;
  /** The brain came from outside, taught by drives this memory never saw. */
  #adopted = false;
  #ownExamples = 0;
  /** The person has shown something: there is a reason to train. */
  #wasTaught = false;
  /** The person has the wheel in autopilot. */
  #wasCorrected = false;
  /** What the sensors showed lately, oldest first. */
  #seen: number[][] = [];
  #lastInputs: number[] | null = null;
  #lastControls: ControlSnapshot | null = null;

  constructor(rng: RandomSource = Math.random) {
    this.#rng = rng;
    this.#memory = new DrivingMemory(rng);
  }

  set learningRate(v: number) {
    this.#learningRate = v;
  }

  get learningRate(): number {
    return this.#learningRate;
  }

  setLearningRate(v: number): void {
    this.#learningRate = v;
  }

  get lastBrainOutput(): ControlSnapshot {
    return this.#lastBrainOutput;
  }

  setLastBrainOutput(output: ControlSnapshot): void {
    this.#lastBrainOutput = output;
  }

  get brainChangedThisFrame(): boolean {
    return this.#brainChangedThisFrame;
  }

  /** Start a frame: nothing has changed in it yet. */
  resetFrame(): void {
    this.#frame++;
    this.#brainChangedThisFrame = false;
  }

  /** Note what the driver sees now. Call it every frame, before `learn`. */
  observe(inputs: number[]): void {
    this.#seen.push(inputs);
    if (this.#seen.length > REACTION_FRAMES + 1) this.#seen.shift();
  }

  /**
   * Remember what the driver did in this situation and train the brain on the
   * memory. `inputs` is used when nothing was observed. A frame that repeats the last one is skipped. Returns whether the
   * brain changed, also kept in `brainChangedThisFrame`.
   */
  learn({ brain, inputs: now, controls }: LearnArgs): boolean {
    this.#brainChangedThisFrame = false;
    if (!this.#wasCorrected && this.#ownExamples > 0) {
      // A correction says that the brain's last moments were wrong.
      this.#memory.forgetSince(this.#frame - CRASH_FRAMES);
    }
    this.#wasCorrected = true;
    this.#wasTaught = true;
    if (!this.#remember(this.#seen[0] ?? now, controls)) return false;
    this.#brainChangedThisFrame = this.#train(brain);
    return this.#brainChangedThisFrame;
  }

  /**
   * The brain drives and nobody corrects it: go over what is remembered. An
   * adopted brain also remembers its own driving, which the person accepts.
   */
  rehearse(brain: Brain, inputs: number[], output: ControlSnapshot): void {
    this.#wasCorrected = false;
    if (this.#adopted && this.#ownExamples < MAX_OWN_EXAMPLES) {
      if (this.#remember(inputs, output)) this.#ownExamples++;
    }
    if (this.#wasTaught && this.#memory.size > 0) this.#train(brain);
  }

  /** The car got a brain that was taught elsewhere: build on it. */
  adoptBrain(): void {
    this.#adopted = true;
  }

  /** The car crashed: the last moments are not an example to follow. */
  forgetCrash(): void {
    this.#memory.forgetSince(this.#frame - CRASH_FRAMES);
    this.#seen = [];
  }

  /** Add the moment to the memory, unless it repeats the last one. */
  #remember(inputs: number[], controls: ControlSnapshot): boolean {
    if (!inputs.every(Number.isFinite)) return false;
    const isDecision =
      this.#lastControls !== null &&
      !sameControls(this.#lastControls, controls);
    this.#lastControls = { ...controls };
    if (!isDecision && !this.#isNovel(inputs)) return false;
    this.#lastInputs = inputs.slice();
    this.#memory.add(
      {
        inputs: this.#lastInputs,
        targets: [
          controls.forward ? 1 : 0,
          controls.left ? 1 : 0,
          controls.right ? 1 : 0,
          controls.reverse ? 1 : 0,
        ],
        frame: this.#frame,
      },
      controls.left || controls.right || controls.reverse,
    );
    return true;
  }

  #train(brain: Brain): boolean {
    if (this.#adopted && this.#memory.size < ADOPTED_MIN_EXAMPLES) return false;
    // A brain loaded into the car after it was built needs a trainer of its own.
    if (!this.#trainer || this.#trainedBrain !== brain) {
      this.#trainer = CarBrainAdapter.createTrainer(brain);
      this.#trainedBrain = brain;
    }
    const settling =
      this.#adopted || this.#memory.size > FINE_TUNE_AFTER ? FINE_TUNE_RATE : 1;
    return this.#trainer.train(() => this.#memory.pick(), {
      rate: this.#learningRate * RATE_SCALE * settling,
      batchCount: BATCHES_PER_FRAME,
      batchSize: BATCH_SIZE,
      noise: INPUT_NOISE,
      rng: this.#rng,
    });
  }

  /** True when any input differs enough from the last recorded frame. */
  #isNovel(inputs: number[]): boolean {
    const last = this.#lastInputs;
    if (last === null || last.length !== inputs.length) return true;
    return inputs.some((v, i) => Math.abs(v - last[i]) > NOVELTY);
  }
}
