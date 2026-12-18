import type { ControlSnapshot } from '../../car/brain/carLearningManager.js';
import { NN_OUTPUT_COUNT } from '../../car/config.js';

/** Number of most recent driving (non-idle) samples the accuracy % covers. */
export const ACCURACY_WINDOW_SIZE = 120;

/**
 * Per-output-channel verdict for one frame, in network output order
 * (forward, left, right, reverse): did the brain agree with the human?
 * `null` means "nothing to compare" (idle or crashed).
 */
export type MatchChannels = (boolean | null)[];

export interface AccuracySample {
  damaged: boolean;
  /** Raw human key holds (not the effective controls the brain may drive). */
  human: ControlSnapshot;
  /** The brain's prediction for this frame. */
  brain: ControlSnapshot;
}

/** What the panel should show after a sample that changed the display. */
export interface AccuracyPanelUpdate {
  match: MatchChannels;
  /** Overall agreement over the window, rounded; null when unavailable. */
  pct: number | null;
  /** Agreement per channel over the window, rounded; null when unavailable. */
  perChannel: (number | null)[];
}

function noMatch(): MatchChannels {
  return new Array<boolean | null>(NN_OUTPUT_COUNT).fill(null);
}

/**
 * Rolling brain-vs-human agreement for Human Backpropagation.
 *
 * Keeps the last {@link ACCURACY_WINDOW_SIZE} driving samples. Idle frames
 * (no drive key held) are not sampled, so the percentage freezes instead of
 * decaying while the user is not driving. Pure state — no DOM, no car.
 */
export class AccuracyTracker {
  #window: MatchChannels[] = [];
  #currentMatch: MatchChannels = noMatch();

  /** This frame's per-channel verdict (all null when idle or crashed). */
  get currentMatch(): MatchChannels {
    return this.#currentMatch;
  }

  /**
   * Forgets the sampled history. The current-frame match and whatever the
   * panel is showing are left alone until the next sample arrives.
   */
  resetWindow(): void {
    this.#window = [];
  }

  /**
   * Feeds one frame. Returns the values the panel should display, or `null`
   * when the display must stay as it is (idle frame).
   */
  update(sample: AccuracySample): AccuracyPanelUpdate | null {
    if (sample.damaged) {
      this.#currentMatch = noMatch();
      this.#window = [];
      return {
        match: this.#currentMatch,
        pct: null,
        perChannel: new Array<number | null>(NN_OUTPUT_COUNT).fill(null),
      };
    }

    // On idle frames (no keys held) there is nothing meaningful to compare — the
    // trained brain still "wants" to drive forward — so freeze the display
    // instead of feeding brain-vs-idle mismatches into the rolling window (which
    // would otherwise drag the number to 0% whenever you stop driving).
    const { human, brain } = sample;
    const driving = human.forward || human.left || human.right || human.reverse;
    if (!driving) {
      this.#currentMatch = noMatch();
      return null;
    }

    const match: MatchChannels = [
      brain.forward === human.forward,
      brain.left === human.left,
      brain.right === human.right,
      brain.reverse === human.reverse,
    ];
    this.#currentMatch = match;

    this.#window.push(match);
    if (this.#window.length > ACCURACY_WINDOW_SIZE) {
      this.#window.shift();
    }

    let total = 0,
      matched = 0;
    const perChannelMatched = new Array<number>(NN_OUTPUT_COUNT).fill(0);
    const perChannelTotal = new Array<number>(NN_OUTPUT_COUNT).fill(0);
    for (const frame of this.#window) {
      for (let i = 0; i < NN_OUTPUT_COUNT; i++) {
        total++;
        perChannelTotal[i]++;
        if (frame[i]) {
          matched++;
          perChannelMatched[i]++;
        }
      }
    }
    const pct = total > 0 ? Math.round((100 * matched) / total) : null;
    const perChannel: (number | null)[] = perChannelTotal.map((t, i) =>
      t > 0 ? Math.round((100 * perChannelMatched[i]) / t) : null,
    );
    return { match, pct, perChannel };
  }
}
