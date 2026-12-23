import { ANIMATION_LOOP_TOOLBAR_TEMPLATE } from './animationLoopToolbarTemplate.js';
import { formatElapsedTime } from '../../math/worldUnits.js';

/**
 * <animation-loop-toolbar> — floating toolbar for the simulator frame loop:
 * play/pause, the render-interval throttle, elapsed time and an FPS readout.
 *
 * It is a VIEW. The loop state (`LoopState` in `ts/rendering/frameLoop.ts`:
 * paused, render interval, elapsed frames) is owned by the simulator shell;
 * the shell pushes it in with the `set…` methods and hears about user input
 * through the `set…Listener` callbacks. The only thing measured here is the
 * FPS readout, which is display-only.
 */
export class AnimationLoopToolbarElement extends HTMLElement {
  #pauseBtn: HTMLButtonElement | null = null;
  #intervalInput: HTMLInputElement | null = null;
  #timeDisplay: HTMLElement | null = null;
  #fpsDisplay: HTMLElement | null = null;

  // Last values shown, re-applied when the element (re)connects.
  #paused: boolean = false;
  #renderInterval: number = 1;
  #elapsedFrames: number = 0;

  #renderedFrames: number = 0;
  #lastFpsUpdate: number = 0;
  #currentFps: number = 0;

  #onPauseToggle: (() => void) | null = null;
  #onRenderIntervalChange: ((interval: number) => void) | null = null;
  #onResetTime: (() => void) | null = null;

  /** Rendered once: a reconnect keeps the DOM, state and listeners. */
  #rendered = false;

  connectedCallback(): void {
    if (this.#rendered) return;
    this.#rendered = true;
    this.id = 'animationLoopToolbar';
    this.innerHTML = AnimationLoopToolbarElement.template;
    this.#pauseBtn = this.querySelector('#loopPauseBtn');
    this.#pauseBtn?.addEventListener('click', () => this.#onPauseToggle?.());

    this.#timeDisplay = this.querySelector('#elapsedTimeDisplay');
    this.querySelector('#resetTimeBtn')?.addEventListener('click', () =>
      this.#onResetTime?.(),
    );

    this.#fpsDisplay = this.querySelector('#fpsDisplay');
    this.#lastFpsUpdate = performance.now();

    const intervalInput = this.querySelector(
      '#renderInterval',
    ) as HTMLInputElement | null;
    this.#intervalInput = intervalInput;
    if (intervalInput) {
      intervalInput.addEventListener('change', () => {
        this.#reportInterval(this.#clampInterval(intervalInput.value));
      });

      const step = (delta: number): void => {
        const next = this.#clampInterval(
          String((Number(intervalInput.value) || 1) + delta),
        );
        intervalInput.value = String(next);
        this.#reportInterval(next);
      };
      this.querySelector('#renderIntervalDec')?.addEventListener('click', () =>
        step(-1),
      );
      this.querySelector('#renderIntervalInc')?.addEventListener('click', () =>
        step(1),
      );
    }

    this.setPaused(this.#paused);
    this.setRenderInterval(this.#renderInterval);
    this.setElapsedFrames(this.#elapsedFrames);
    this.#updateFpsDisplay();
  }

  // ── User input out ───────────────────────────────────

  /** The play/pause button was clicked. The owner decides the new state. */
  setPauseToggleListener(cb: () => void): void {
    this.#onPauseToggle = cb;
  }

  /**
   * The user chose a render interval (animation frames per drawn frame),
   * already clamped to [1, 60].
   */
  setRenderIntervalListener(cb: (interval: number) => void): void {
    this.#onRenderIntervalChange = cb;
  }

  /** The reset-elapsed-time button was clicked. */
  setResetTimeListener(cb: () => void): void {
    this.#onResetTime = cb;
  }

  // ── Loop state in ────────────────────────────────────

  /** Show the paused state on the play/pause button. */
  setPaused(paused: boolean): void {
    this.#paused = paused;
    if (this.#pauseBtn) {
      this.#pauseBtn
        .querySelector('app-icon')
        ?.setAttribute('name', paused ? 'play' : 'pause');
      this.#pauseBtn.classList.toggle('active', !paused);
      const name = this.#pauseBtn.querySelector('.loop-pause-name');
      if (name) name.textContent = paused ? 'Play' : 'Pause';
    }
  }

  /** Show the render interval in the number input. */
  setRenderInterval(interval: number): void {
    this.#renderInterval = interval;
    if (this.#intervalInput) this.#intervalInput.value = String(interval);
  }

  /** Show the elapsed simulation time, given in animation frames. */
  setElapsedFrames(frames: number): void {
    this.#elapsedFrames = frames;
    if (this.#timeDisplay) {
      this.#timeDisplay.textContent = formatElapsedTime(frames);
    }
  }

  /** Record one animation frame for the FPS readout (drawn frames count). */
  recordFrame(isRenderFrame: boolean = false): void {
    if (isRenderFrame) {
      this.#renderedFrames++;
      this.#updateFpsCounter();
    }
  }

  #reportInterval(interval: number): void {
    this.#renderInterval = interval;
    this.#onRenderIntervalChange?.(interval);
  }

  #clampInterval(value: string): number {
    const v = Math.round(Number(value));
    return Number.isFinite(v) ? Math.min(60, Math.max(1, v)) : 1;
  }

  /** Update FPS counter once per second. */
  #updateFpsCounter(): void {
    const now = performance.now();
    const elapsed = now - this.#lastFpsUpdate;

    if (elapsed >= 1000) {
      this.#currentFps = Math.round((this.#renderedFrames * 1000) / elapsed);
      this.#renderedFrames = 0;
      this.#lastFpsUpdate = now;
      this.#updateFpsDisplay();
    }
  }

  /** Update the FPS display element. */
  #updateFpsDisplay(): void {
    if (this.#fpsDisplay) {
      this.#fpsDisplay.textContent = `${this.#currentFps} fps`;
    }
  }

  static readonly template = ANIMATION_LOOP_TOOLBAR_TEMPLATE;
}

customElements.define('animation-loop-toolbar', AnimationLoopToolbarElement);
