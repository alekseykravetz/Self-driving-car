import type { RandomSource } from '../../math/utils.js';
import type { TrainingExample } from './carBrainAdapter.js';

/** Examples kept per kind: about ten minutes of driving in all. */
const CAPACITY = 20_000;

interface Remembered extends TrainingExample {
  /** When it was recorded, on the caller's frame counter. */
  frame: number;
}

/**
 * Everything the driver has shown, for training to draw from. Straight driving
 * and manoeuvres (steering, braking) are kept apart and drawn equally often:
 * most of a drive is straight, and the turns would drown in it. A full memory
 * replaces a random example, not the oldest, so the beginning of a long drive
 * is not the first thing to go.
 */
export class DrivingMemory {
  #straight: Remembered[] = [];
  #manoeuvres: Remembered[] = [];
  #rng: RandomSource;

  constructor(rng: RandomSource) {
    this.#rng = rng;
  }

  get size(): number {
    return this.#straight.length + this.#manoeuvres.length;
  }

  add(example: Remembered, isManoeuvre: boolean): void {
    const kind = isManoeuvre ? this.#manoeuvres : this.#straight;
    if (kind.length < CAPACITY) kind.push(example);
    else kind[Math.floor(this.#rng() * CAPACITY)] = example;
  }

  /** Drop what was recorded at `frame` or later: it led to a crash. */
  forgetSince(frame: number): void {
    const isOlder = (e: Remembered): boolean => e.frame < frame;
    this.#straight = this.#straight.filter(isOlder);
    this.#manoeuvres = this.#manoeuvres.filter(isOlder);
  }

  /** A random example: a manoeuvre half of the time. Needs `size > 0`. */
  pick(): TrainingExample {
    const wantsManoeuvre = this.#rng() < 0.5;
    const kind =
      this.#straight.length === 0 ||
      (wantsManoeuvre && this.#manoeuvres.length > 0)
        ? this.#manoeuvres
        : this.#straight;
    return kind[Math.floor(this.#rng() * kind.length)];
  }
}
