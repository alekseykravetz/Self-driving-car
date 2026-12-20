import { isRecord } from '../math/serialization.js';

/**
 * One bundled world as `store/manifest.json` describes it. A field the
 * manifest does not give is `null`: the page then has to fetch the world
 * body to learn it.
 */
export interface StoreWorldMeta {
  file: string;
  /** Size of the `.world` file in bytes. */
  bytes: number | null;
  /** Number of road segments. */
  roads: number | null;
  hasStart: boolean | null;
  hasTarget: boolean | null;
}

export interface StoreManifest {
  worlds: StoreWorldMeta[];
  cars: string[];
}

/** True when the manifest says everything a selector row needs. */
export function isDescribed(meta: StoreWorldMeta): boolean {
  return meta.hasStart !== null && meta.hasTarget !== null;
}

const count = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : null;

const flag = (value: unknown): boolean | null =>
  typeof value === 'boolean' ? value : null;

function parseWorldMeta(raw: unknown): StoreWorldMeta | null {
  // The first manifest format: a bare file name, nothing known about it.
  if (typeof raw === 'string') {
    return raw === ''
      ? null
      : {
          file: raw,
          bytes: null,
          roads: null,
          hasStart: null,
          hasTarget: null,
        };
  }
  if (!isRecord(raw) || typeof raw.file !== 'string' || raw.file === '') {
    return null;
  }
  return {
    file: raw.file,
    bytes: count(raw.bytes),
    roads: count(raw.roads),
    hasStart: flag(raw.hasStart),
    hasTarget: flag(raw.hasTarget),
  };
}

/**
 * Read `store/manifest.json`. Tolerant: an entry it cannot use is dropped,
 * and both formats of a world entry are accepted — a file name (the page
 * fetches the body to describe it) or `{ file, bytes, roads, hasStart,
 * hasTarget }` as written by `npm run store:manifest`.
 */
export function parseStoreManifest(raw: unknown): StoreManifest {
  const source = isRecord(raw) ? raw : {};
  const worlds = Array.isArray(source.worlds) ? source.worlds : [];
  const cars = Array.isArray(source.cars) ? source.cars : [];
  return {
    worlds: worlds
      .map(parseWorldMeta)
      .filter((w): w is StoreWorldMeta => w !== null),
    cars: cars.filter((c): c is string => typeof c === 'string' && c !== ''),
  };
}
