import type { CarInfo } from '../../car/car.js';
import { LS_KEYS } from '../../storage/localStore.js';

/** localStorage key holding the human-trained car (a single `CarInfo`). */
export const HUMAN_TRAINED_CAR_KEY = LS_KEYS.humanTrainedCar;

/** Eligible simulator updates between periodic saves. */
const AUTO_SAVE_INTERVAL = 60;

/** The slice of `Storage` the saver writes through. */
export interface BrainSaveStorage {
  setItem(key: string, value: string): void;
}

export interface BrainAutoSaveOptions {
  /** Current car to persist, looked up at save time; null when there is none. */
  getCarInfo: () => CarInfo | null;
  storage: BrainSaveStorage;
  /** Called after each successful write (e.g. to flip the saved indicator). */
  onSaved: () => void;
  /**
   * Called when the browser refuses a write (quota exceeded or storage
   * blocked). The save is skipped; the next `tick`/`saveNow` tries again.
   */
  onSaveFailed?: (error: unknown) => void;
}

/**
 * Persists the human-trained brain: immediately on demand (`saveNow`) and
 * every {@link AUTO_SAVE_INTERVAL} simulator updates (`tick`). An immediate
 * save does not restart the periodic cadence.
 */
export class BrainAutoSave {
  #options: BrainAutoSaveOptions;
  #ticksSinceSave = 0;

  constructor(options: BrainAutoSaveOptions) {
    this.#options = options;
  }

  /**
   * Writes the current car now and returns whether it was written. No-op
   * (false) when there is no car. A refused write never throws: `tick` runs
   * inside the simulator's frame loop, where an exception would stop the loop.
   */
  saveNow(): boolean {
    const info = this.#options.getCarInfo();
    if (!info) return false;
    try {
      this.#options.storage.setItem(
        HUMAN_TRAINED_CAR_KEY,
        JSON.stringify(info),
      );
    } catch (error) {
      this.#options.onSaveFailed?.(error);
      return false;
    }
    this.#options.onSaved();
    return true;
  }

  /** Counts one eligible simulator update; saves on every 60th. */
  tick(): void {
    this.#ticksSinceSave++;
    if (this.#ticksSinceSave >= AUTO_SAVE_INTERVAL) {
      this.saveNow();
      this.#ticksSinceSave = 0;
    }
  }
}
