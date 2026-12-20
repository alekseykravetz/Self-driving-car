/**
 * The one `requestAnimationFrame` loop.
 *
 * Every animated host (the simulator shell, the world-editor page, the landing
 * preview) composes a `FrameLoop` instead of scheduling frames by hand, so the
 * three guarantees below hold everywhere:
 *
 *   - **One loop.** `start()` / `startNow()` are idempotent: starting a
 *     running loop does nothing, so there is never a second chain of frames.
 *   - **Errors are contained.** A throw from `step` or `render` stops the
 *     loop, is kept in `error`, and is handed to `onError` — the next frame is
 *     not scheduled, and the host decides how to show it.
 *   - **Blocking modals suspend, they do not stop.** While suspended the loop
 *     keeps running `render` (the host may draw less) but never `step`.
 *
 * **Pacing.** By default one animation frame is one `step`, so the simulation
 * runs at the display's refresh rate (what training wants: as many steps as
 * the machine gives). `setStepRate(n)` switches to real-time pacing for the
 * pages a human drives: `n` steps per second whatever the refresh rate. A
 * frame then runs the steps that have come due — none on most frames of a
 * 144 Hz display (such a frame is skipped: nothing changed, nothing is
 * drawn), more than one after a slow frame, but never more than
 * `MAX_CATCH_UP_STEPS`, so a long stall is dropped rather than replayed.
 *
 * Base layer: no DOM beyond `requestAnimationFrame` / `cancelAnimationFrame`,
 * which only this module may call (lint-enforced).
 */

/** What a host gives the loop. */
export interface FrameLoopHost {
  /** Advance ALL simulation state by one frame. Never runs while suspended. */
  step(): void;
  /**
   * Draw the current state; must not change simulation state. Runs on every
   * frame, suspended or not (`FrameLoop.suspended` tells the host which).
   */
  render(time: number): void;
  /** `step` or `render` threw: the loop has stopped. Make it visible. */
  onError(error: unknown): void;
}

/**
 * Pacing state of a simulator page. Owned by the loop's host — a toolbar only
 * shows it and reports user input back.
 */
export class LoopState {
  /** User pause: frames keep drawing, the simulation does not step. */
  paused = false;
  /** Animation frames per drawn frame (1 = draw every frame). */
  renderInterval = 1;
  /** Animation frames that ran while not paused (the elapsed-time clock). */
  elapsedFrames = 0;
}

/** Most steps one frame runs to catch up with real time in paced mode. */
export const MAX_CATCH_UP_STEPS = 3;

/**
 * A frame this close to one step period (in steps) counts as exactly one: on
 * a display at about the step rate every frame steps once, with no judder
 * from timer noise (a frame of 16.5 ms then 16.9 ms would give 0 and 2 steps).
 */
const ONE_STEP_TOLERANCE = 0.1;

export class FrameLoop {
  #host: FrameLoopHost;
  // Pending frame request, or null when none is scheduled.
  #handle: number | null = null;
  #running = false;
  #suspended = 0;
  #error: unknown = null;

  // Real-time pacing: the step period in ms (null = one step per frame), the
  // time of the previous paced frame, and the fraction of a step carried over.
  #stepMs: number | null = null;
  #lastTime: number | null = null;
  #owedSteps = 0;

  constructor(host: FrameLoopHost) {
    this.#host = host;
  }

  /** True from `start()` / `startNow()` until `stop()` or an error. */
  get running(): boolean {
    return this.#running;
  }

  /** True while at least one `suspend()` has not been matched by `resume()`. */
  get suspended(): boolean {
    return this.#suspended > 0;
  }

  /** What stopped the loop, or null. Cleared by the next start. */
  get error(): unknown {
    return this.#error;
  }

  /** Steps per second in real-time pacing, or null when stepping per frame. */
  get stepRate(): number | null {
    return this.#stepMs === null ? null : 1000 / this.#stepMs;
  }

  /**
   * Pace the simulation in real time: `stepsPerSecond` steps per second at
   * any refresh rate. `null` (the default) steps once per animation frame.
   */
  setStepRate(stepsPerSecond: number | null): void {
    if (stepsPerSecond !== null && !(stepsPerSecond > 0)) {
      throw new RangeError('FrameLoop.setStepRate: rate must be positive');
    }
    this.#stepMs = stepsPerSecond === null ? null : 1000 / stepsPerSecond;
    this.#resetPacing();
  }

  /** Start the loop on the next animation frame. No-op when running. */
  start(): void {
    if (this.#running) return;
    this.#begin();
    this.#schedule();
  }

  /**
   * Start the loop with one frame run synchronously, for a host that must be
   * painted before the browser's next animation frame. No-op when running.
   */
  startNow(time: number = 0): void {
    if (this.#running) return;
    this.#begin();
    this.#frame(time, 1);
  }

  /** Stop the loop and cancel the pending frame. Safe inside a frame. */
  stop(): void {
    this.#running = false;
    this.#resetPacing();
    if (this.#handle !== null) {
      cancelAnimationFrame(this.#handle);
      this.#handle = null;
    }
  }

  /** Hold the simulation (a blocking modal opened). Calls nest. */
  suspend(): void {
    this.#suspended++;
  }

  /** Release one `suspend()`. An unmatched call is ignored. */
  resume(): void {
    if (this.#suspended > 0) this.#suspended--;
  }

  #begin(): void {
    this.#running = true;
    this.#error = null;
  }

  #schedule(): void {
    if (this.#handle !== null) return;
    this.#handle = requestAnimationFrame(this.#tick);
  }

  #resetPacing(): void {
    this.#lastTime = null;
    this.#owedSteps = 0;
  }

  /** How many steps are due at `time`. Always 1 when not paced. */
  #dueSteps(time: number): number {
    const stepMs = this.#stepMs;
    if (stepMs === null) return 1;
    const last = this.#lastTime;
    this.#lastTime = time;
    // The first paced frame has nothing to measure against: step once.
    if (last === null) return 1;

    let due = Math.max(0, time - last) / stepMs;
    if (Math.abs(due - 1) < ONE_STEP_TOLERANCE) due = 1;
    this.#owedSteps = Math.min(this.#owedSteps + due, MAX_CATCH_UP_STEPS);
    // The epsilon absorbs float error in the sum (0.41666… × 12 is "4.9999…").
    const steps = Math.floor(this.#owedSteps + 1e-9);
    this.#owedSteps = Math.max(0, this.#owedSteps - steps);
    return steps;
  }

  #tick = (time: number): void => {
    this.#handle = null;
    this.#frame(time, this.#dueSteps(time));
  };

  /** One frame: `steps` simulation steps (none while suspended), one render. */
  #frame(time: number, steps: number): void {
    try {
      if (this.#suspended > 0) {
        // Time spent behind a modal is not owed to the simulation.
        this.#owedSteps = 0;
        this.#host.render(time);
      } else if (steps > 0) {
        // `stop()` or `suspend()` from inside a step ends the catch-up.
        for (
          let i = 0;
          i < steps && (i === 0 || (this.#running && this.#suspended === 0));
          i++
        ) {
          this.#host.step();
        }
        this.#host.render(time);
      }
      // Paced, and no step came due: nothing changed, so nothing is drawn.
    } catch (error) {
      this.#running = false;
      this.#error = error;
      this.#host.onError(error);
      return;
    }
    // `stop()` during the frame wins; a restart during it already scheduled.
    if (this.#running) this.#schedule();
  }
}
