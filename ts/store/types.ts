import type { CarInfo } from '../car/car.js';

/** A bundled world. `data` is `null` until its body has been fetched. */
export interface StoreWorldEntry {
  filename: string;
  data: object | null;
  hasStartMarker: boolean;
  hasEndMarker: boolean;
}

export interface StoreCarEntry {
  filename: string;
  data: CarInfo;
}

export interface LocalStorageEntry {
  key: string;
  size: number;
  count: number | null;
}

/** Origin of a world/car asset shown in the selectors. */
export type AssetSource = 'store' | 'loaded' | 'editor';

/** A world file loaded by the user (persisted to localStorage when it fits). */
export interface LoadedWorldEntry {
  /** Full asset id, e.g. `loaded:abc123`. */
  id: string;
  name: string;
  data: object;
}

/** A car file loaded by the user (persisted to localStorage when it fits). */
export interface LoadedCarEntry {
  /** Full asset id, e.g. `loaded:abc123`. */
  id: string;
  name: string;
  data: CarInfo;
}

/**
 * A world from any source as a selector row: everything but the body. A
 * bundled world is listed from the manifest before its file is fetched.
 */
export interface WorldListEntry {
  /** Full asset id: `store:<file>` | `loaded:<id>` | `editor`. */
  id: string;
  name: string;
  source: AssetSource;
  /** False when a just-loaded file did not fit in browser storage. */
  persisted?: boolean;
  hasStartMarker: boolean;
  hasEndMarker: boolean;
  /** Number of road segments; absent or `null` when not known without the body. */
  roadCount?: number | null;
  /** File size in bytes, when the manifest gives it. */
  bytes?: number | null;
}

/** A world with its body, as handed to `onWorldSelected`. */
export interface UnifiedWorldEntry extends WorldListEntry {
  data: object;
}

/** A car entry from any source, ready for the selector list. */
export interface UnifiedCarEntry {
  /** Full asset id: `store:<file>` | `loaded:<id>`. */
  id: string;
  name: string;
  source: AssetSource;
  /** False when a just-loaded file did not fit in browser storage. */
  persisted?: boolean;
  data: CarInfo;
}
