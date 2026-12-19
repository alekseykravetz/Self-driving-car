/**
 * The one access point to `localStorage`.
 *
 * Every key the app persists is named in {@link LS_KEYS}, so the landing-page
 * storage tab, the docs table and the code cannot drift apart. Reads never
 * throw (blocked storage and corrupt JSON both read as "nothing saved"), and
 * writes report failure instead of throwing: large worlds make "storage is
 * full" an ordinary state, and an exception inside a frame loop stops the
 * simulator.
 *
 * ESLint bans the `localStorage` global everywhere else in `ts/`.
 */

import { safeJsonParse } from '../math/serialization.js';

/** Every persisted key. Add new keys here, never as a string at a call site. */
export const LS_KEYS = {
  /** Top-K car configs with brains (training). */
  bestPool: 'bestPool',
  /** Cars loaded via the race page's "Load car(s)". */
  raceCars: 'raceCars',
  /** World saved by the world editor. */
  editorWorld: 'editorWorld',
  /** User-loaded `.world` files. */
  loadedWorlds: 'loadedWorlds',
  /** User-loaded `.car` files. */
  loadedCars: 'loadedCars',
  /** Human-backprop trained brain (a single CarInfo). */
  humanTrainedCar: 'humanTrainedCar',
  /** Active store world id. */
  activeWorld: 'store:activeWorld',
  /** Active store car ids. */
  activeCar: 'store:activeCar',
  /** Simulator per-layer visibility preference. */
  simWorldLayers: 'sim:worldLayers',
  /** World-editor per-layer visibility preference. */
  editorWorldLayers: 'editor:worldLayers',
  /** Signage display-language preference. */
  signageLanguage: 'sim:signageLanguage',
  /** Phone-camera marker detection threshold. */
  markerThreshold: 'markerThreshold',
} as const;

/** Keys from older versions, read once for migration and then removed. */
export const LEGACY_LS_KEYS = {
  /** Editor world before it was renamed to `editorWorld`. */
  world: 'world',
  bestBrain: 'bestBrain',
  bestBrains: 'bestBrains',
  bestCarInfo: 'bestCarInfo',
} as const;

/** Prefix of the per-toolbar collapse flags (`toolbar-collapsed:<id>`). */
export const TOOLBAR_COLLAPSED_PREFIX = 'toolbar-collapsed:';

export type LocalStoreKey =
  | (typeof LS_KEYS)[keyof typeof LS_KEYS]
  | (typeof LEGACY_LS_KEYS)[keyof typeof LEGACY_LS_KEYS]
  | `${typeof TOOLBAR_COLLAPSED_PREFIX}${string}`;

/** Keys shown (exportable, deletable) in the landing page's storage tab. */
export const TRACKED_LS_KEYS: readonly LocalStoreKey[] = Object.values(LS_KEYS);

/** Tracked keys whose value is a JSON array (the tab shows an item count). */
export const ARRAY_LS_KEYS: readonly string[] = [
  LS_KEYS.bestPool,
  LS_KEYS.raceCars,
  LS_KEYS.loadedWorlds,
  LS_KEYS.loadedCars,
  LS_KEYS.activeCar,
];

/** The browser storage, or null where it is missing or blocked. */
function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // access itself can throw (blocked cookies, sandboxed frame)
  }
}

/** Raw string value, or null when absent or storage is unavailable. */
export function readString(key: LocalStoreKey): string | null {
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** Parsed JSON value, or null when absent, unavailable or not valid JSON. */
export function readJson<T>(key: LocalStoreKey): T | null {
  return safeJsonParse<T>(readString(key));
}

/**
 * Store a string. Returns false when the browser refuses the write (quota
 * exceeded, storage blocked) — the caller decides how to tell the user.
 */
export function writeString(key: LocalStoreKey, value: string): boolean {
  try {
    const store = storage();
    if (!store) return false;
    store.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** Store a value as JSON. Returns false when the write is refused. */
export function writeJson(key: LocalStoreKey, value: unknown): boolean {
  let json: string;
  try {
    json = JSON.stringify(value);
  } catch {
    return false; // circular structure
  }
  return writeString(key, json);
}

/** Delete a key. Never throws. */
export function remove(key: LocalStoreKey): void {
  try {
    storage()?.removeItem(key);
  } catch {
    /* storage unavailable — nothing to remove */
  }
}

/** Whether `key` is one of the tracked keys (a type guard for raw strings). */
export function isTrackedKey(key: string): key is LocalStoreKey {
  return (TRACKED_LS_KEYS as readonly string[]).includes(key);
}
