/**
 * The draw-interval field is hidden (`.loop-frames`): the Settings menu of
 * <world-setup> shows the same value.
 */
export const ANIMATION_LOOP_TOOLBAR_TEMPLATE = `
    <button
      type="button"
      id="loopPauseBtn"
      class="loop-pause-btn active"
      data-tooltip="Pause / resume the simulation"
    >
      <app-icon name="pause"></app-icon>
      <span class="loop-pause-name">Pause</span>
    </button>

    <div class="loop-frames">
      <button type="button" class="num-btn" id="renderIntervalDec">
        <app-icon name="minus"></app-icon>
      </button>
      <input
        type="number"
        id="renderInterval"
        min="1"
        max="60"
        step="1"
        value="1"
      />
      <button type="button" class="num-btn" id="renderIntervalInc">
        <app-icon name="plus"></app-icon>
      </button>
    </div>

    <span
      id="elapsedTimeDisplay"
      class="elapsed-time"
      data-tooltip="Elapsed simulation time (HH:MM:SS)"
    >
      00:00:00
    </span>
    <span
      id="fpsDisplay"
      class="fps-display"
      data-tooltip="Actual rendering frames per second"
    >
      0 fps
    </span>
    <button
      type="button"
      id="resetTimeBtn"
      class="reset-time-btn"
      aria-label="Reset elapsed time"
      data-tooltip="Reset elapsed time"
    >
      <app-icon name="restart"></app-icon>
    </button>
`;
