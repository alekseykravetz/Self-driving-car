import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  ARRAY_LS_KEYS,
  LS_KEYS,
  TRACKED_LS_KEYS,
  isTrackedKey,
  readJson,
  readString,
  remove,
  writeJson,
  writeString,
} from '../../../ts/storage/localStore.js';

/** In-memory stand-in for the browser's `localStorage`. */
function fakeStorage(): Storage & { data: Record<string, string> } {
  const data: Record<string, string> = {};
  return {
    data,
    get length() {
      return Object.keys(data).length;
    },
    clear: () => {
      for (const k in data) delete data[k];
    },
    getItem: (k: string) => (k in data ? data[k] : null),
    key: (i: number) => Object.keys(data)[i] ?? null,
    removeItem: (k: string) => {
      delete data[k];
    },
    setItem: (k: string, v: string) => {
      data[k] = v;
    },
  };
}

function quotaError(): Error {
  const err = new Error('quota');
  err.name = 'QuotaExceededError';
  return err;
}

describe('localStore', () => {
  let storage: ReturnType<typeof fakeStorage>;

  beforeEach(() => {
    storage = fakeStorage();
    vi.stubGlobal('localStorage', storage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('key registry', () => {
    it('tracks every registered key exactly once', () => {
      expect([...TRACKED_LS_KEYS].sort()).toEqual(
        Object.values(LS_KEYS).sort(),
      );
      expect(new Set(TRACKED_LS_KEYS).size).toBe(TRACKED_LS_KEYS.length);
    });

    it('keeps the stored key names stable (saved data depends on them)', () => {
      expect(LS_KEYS).toEqual({
        bestPool: 'bestPool',
        raceCars: 'raceCars',
        editorWorld: 'editorWorld',
        loadedWorlds: 'loadedWorlds',
        loadedCars: 'loadedCars',
        humanTrainedCar: 'humanTrainedCar',
        activeWorld: 'store:activeWorld',
        activeCar: 'store:activeCar',
        simWorldLayers: 'sim:worldLayers',
        editorWorldLayers: 'editor:worldLayers',
        signageLanguage: 'sim:signageLanguage',
        markerThreshold: 'markerThreshold',
      });
    });

    it('array-backed keys are all tracked', () => {
      for (const key of ARRAY_LS_KEYS) expect(isTrackedKey(key)).toBe(true);
    });

    it('isTrackedKey rejects anything else', () => {
      expect(isTrackedKey('bestPool')).toBe(true);
      expect(isTrackedKey('toolbar-collapsed:x')).toBe(false);
      expect(isTrackedKey('someOtherSitesKey')).toBe(false);
    });
  });

  describe('reading', () => {
    it('returns null for an absent key', () => {
      expect(readString(LS_KEYS.bestPool)).toBeNull();
      expect(readJson(LS_KEYS.bestPool)).toBeNull();
    });

    it('round-trips a JSON value', () => {
      expect(writeJson(LS_KEYS.raceCars, [{ a: 1 }])).toBe(true);
      expect(storage.data.raceCars).toBe('[{"a":1}]');
      expect(readJson(LS_KEYS.raceCars)).toEqual([{ a: 1 }]);
    });

    it('reads corrupt JSON as nothing saved', () => {
      storage.data.bestPool = '{not json';
      expect(readJson(LS_KEYS.bestPool)).toBeNull();
      expect(readString(LS_KEYS.bestPool)).toBe('{not json');
    });

    it('does not throw when reading is blocked', () => {
      storage.getItem = () => {
        throw new Error('SecurityError');
      };
      expect(readString(LS_KEYS.activeWorld)).toBeNull();
      expect(readJson(LS_KEYS.activeWorld)).toBeNull();
    });
  });

  describe('writing', () => {
    it('reports a refused write instead of throwing', () => {
      storage.setItem = () => {
        throw quotaError();
      };
      expect(writeString(LS_KEYS.activeWorld, 'x')).toBe(false);
      expect(writeJson(LS_KEYS.editorWorld, { big: true })).toBe(false);
    });

    it('reports a value that cannot be serialised', () => {
      const circular: { self?: unknown } = {};
      circular.self = circular;
      expect(writeJson(LS_KEYS.editorWorld, circular)).toBe(false);
      expect(storage.data.editorWorld).toBeUndefined();
    });

    it('remove deletes the key and never throws', () => {
      writeString(LS_KEYS.markerThreshold, '70');
      remove(LS_KEYS.markerThreshold);
      expect(readString(LS_KEYS.markerThreshold)).toBeNull();

      storage.removeItem = () => {
        throw new Error('blocked');
      };
      expect(() => remove(LS_KEYS.markerThreshold)).not.toThrow();
    });
  });

  describe('no storage at all (Node, sandboxed frame)', () => {
    it('reads as empty and writes report failure', () => {
      vi.stubGlobal('localStorage', undefined);
      expect(readString(LS_KEYS.bestPool)).toBeNull();
      expect(writeString(LS_KEYS.bestPool, '[]')).toBe(false);
      expect(() => remove(LS_KEYS.bestPool)).not.toThrow();
    });
  });
});
