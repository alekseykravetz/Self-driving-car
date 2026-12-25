/** Where a car was and how fast it went. */
export interface DrivePose {
  x: number;
  y: number;
  angle: number;
  speed: number;
}

/** How far back a crash takes the car: 3 s, time enough to correct it. */
const REWIND_FRAMES = 180;
/** Crashes at one spot before the car goes back to the start instead. */
const MAX_REPEATS = 4;

/**
 * After a crash, the car goes on from a few seconds earlier, so the person can
 * show the turn it missed instead of driving there from the start again. A
 * spot that keeps ending in a crash is given up: the pose there may be hopeless.
 */
export class CrashRewind {
  #poses: DrivePose[] = [];
  #repeats = 0;
  /** Frames driven since the last rewind. */
  #driven = 0;

  /** Remember this frame's pose. Call it only while the car is whole. */
  record({ x, y, angle, speed }: DrivePose): void {
    this.#poses.push({ x, y, angle, speed });
    if (this.#poses.length > REWIND_FRAMES) this.#poses.shift();
    this.#driven++;
    // It got past the spot, with a margin: the next crash is another one.
    if (this.#driven > REWIND_FRAMES * 2) this.#repeats = 0;
  }

  /** The pose to go on from after a crash; `null` means the start. */
  afterCrash(): DrivePose | null {
    const pose = this.#poses[0];
    this.#driven = 0;
    this.#repeats++;
    if (!pose || this.#repeats > MAX_REPEATS) {
      this.reset();
      return null;
    }
    this.#poses = [pose];
    return pose;
  }

  /** The car was put somewhere else: what came before does not lead here. */
  reset(): void {
    this.#poses = [];
    this.#repeats = 0;
    this.#driven = 0;
  }
}
