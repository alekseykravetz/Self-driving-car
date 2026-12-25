import { SIMULATION_FPS } from '../../math/worldUnits.js';

/**
 * Where the lesson is: the person shows how to drive, the car drives itself,
 * or the person corrects it.
 */
export type TeachingStep = 'show' | 'drive' | 'correct';

/** Seconds of driving to show before the car takes the wheel. */
export const SHOW_SECONDS = 30;

export interface TeachingFrame {
  autopilot: boolean;
  /** In autopilot: the person has the wheel. */
  correcting: boolean;
  learning: boolean;
  /** The person holds a drive key. */
  driving: boolean;
  /** The car moves. */
  moving: boolean;
}

/** Follows one lesson frame by frame. Pure state: no DOM, no car. */
export class TeachingProgress {
  #step: TeachingStep = 'show';
  #shownFrames = 0;
  #soloFrames = 0;
  #bestSoloFrames = 0;

  get step(): TeachingStep {
    return this.#step;
  }

  /** How much of the showing is done, 0 to 1. */
  get shown(): number {
    return Math.min(1, this.#shownFrames / (SHOW_SECONDS * SIMULATION_FPS));
  }

  /** Seconds the car has driven without a crash or a correction. */
  get soloSeconds(): number {
    return Math.floor(this.#soloFrames / SIMULATION_FPS);
  }

  get bestSoloSeconds(): number {
    return Math.floor(this.#bestSoloFrames / SIMULATION_FPS);
  }

  /**
   * Count one frame. Returns true on the frame that completes the showing:
   * the car should take the wheel.
   */
  update(frame: TeachingFrame): boolean {
    if (!frame.autopilot) {
      if (this.#step !== 'show') this.#startShowing();
      if (!frame.learning || !frame.driving || !frame.moving) return false;
      this.#shownFrames++;
      return this.#shownFrames === SHOW_SECONDS * SIMULATION_FPS;
    }
    this.#step = frame.correcting ? 'correct' : 'drive';
    if (frame.correcting) {
      this.endSolo();
    } else if (frame.moving) {
      this.#soloFrames++;
      this.#bestSoloFrames = Math.max(this.#bestSoloFrames, this.#soloFrames);
    }
    return false;
  }

  /** A crash, or the car was moved: the next stretch counts from zero. */
  endSolo(): void {
    this.#soloFrames = 0;
  }

  /** Another car or brain: a new lesson. */
  reset(): void {
    this.#startShowing();
    this.#bestSoloFrames = 0;
  }

  #startShowing(): void {
    this.#step = 'show';
    this.#shownFrames = 0;
    this.#soloFrames = 0;
  }
}
