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

export class FrameLoop {
  #host: FrameLoopHost;
  // Pending frame request, or null when none is scheduled.
  #handle: number | null = null;
  #running = false;
  #suspended = 0;
  #error: unknown = null;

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
    this.#tick(time);
  }

  /** Stop the loop and cancel the pending frame. Safe inside a frame. */
  stop(): void {
    this.#running = false;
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

  #tick = (time: number): void => {
    this.#handle = null;
    try {
      if (this.#suspended === 0) this.#host.step();
      this.#host.render(time);
    } catch (error) {
      this.#running = false;
      this.#error = error;
      this.#host.onError(error);
      return;
    }
    // `stop()` during the frame wins; a restart during it already scheduled.
    if (this.#running) this.#schedule();
  };
}
