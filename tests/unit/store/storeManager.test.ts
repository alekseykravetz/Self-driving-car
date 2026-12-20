import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import {
  smGenId,
  smWorldMarkers,
  smPersist,
  smNormalizeWorldId,
  smReadActiveCarIds,
  smCountItems,
  StoreManager,
} from '../../../ts/store/storeManager.js';
import type { CarInfo } from '../../../ts/car/car.js';

/**
 * `StoreManager` is a singleton with a private constructor; these tests need a
 * fresh, isolated instance each time, so reach the constructor through a typed
 * accessor.
 */
function newStoreManager(): StoreManager {
  const Ctor = StoreManager as unknown as new () => StoreManager;
  return new Ctor();
}

/** Minimal stand-in for a saved car: the store only stores and returns it. */
function stubCarInfo(): CarInfo {
  return { brain: [], controls: [] } as unknown as CarInfo;
}

/** Smallest world / car that pass the file validators. */
const VALID_WORLD = { graph: { points: [], segments: [] } };
const VALID_CAR = {
  maxSpeed: 3,
  friction: 0.05,
  acceleration: 0.2,
  width: 30,
  height: 50,
  sensor: { rayCount: 5, raySpread: 1.57, rayLength: 150, rayOffset: 0 },
};

// Shared localStorage mock for tests that need it
const store: Record<string, string> = {};
function installLocalStorageMock(): void {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => {
      store[key] = value;
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      for (const k in store) delete store[k];
    },
    get length() {
      return Object.keys(store).length;
    },
    key: (i: number) => Object.keys(store)[i] ?? null,
  });
}
installLocalStorageMock();

describe('smGenId', () => {
  it('returns a non-empty string', () => {
    const id = smGenId();
    expect(id).toBeTruthy();
    expect(typeof id).toBe('string');
  });

  it('consecutive calls return different values', () => {
    const id1 = smGenId();
    const id2 = smGenId();
    expect(id1).not.toBe(id2);
  });
});

describe('smWorldMarkers', () => {
  it('data with start marking returns hasStartMarker: true', () => {
    const data = { markings: [{ type: 'start' }] };
    const result = smWorldMarkers(data);
    expect(result.hasStartMarker).toBe(true);
    expect(result.hasEndMarker).toBe(false);
  });

  it('data with target marking returns hasEndMarker: true', () => {
    const data = { markings: [{ type: 'target' }] };
    const result = smWorldMarkers(data);
    expect(result.hasStartMarker).toBe(false);
    expect(result.hasEndMarker).toBe(true);
  });

  it('data with both markings returns both true', () => {
    const data = { markings: [{ type: 'start' }, { type: 'target' }] };
    const result = smWorldMarkers(data);
    expect(result.hasStartMarker).toBe(true);
    expect(result.hasEndMarker).toBe(true);
  });

  it('data with no markings returns both false', () => {
    const data = {};
    const result = smWorldMarkers(data);
    expect(result.hasStartMarker).toBe(false);
    expect(result.hasEndMarker).toBe(false);
  });

  it('data with empty markings array returns both false', () => {
    const data = { markings: [] };
    const result = smWorldMarkers(data);
    expect(result.hasStartMarker).toBe(false);
    expect(result.hasEndMarker).toBe(false);
  });
});

describe('smPersist', () => {
  beforeEach(() => {
    for (const k in store) delete store[k];
  });

  it('stores JSON-stringified value to localStorage', () => {
    expect(smPersist('loadedWorlds', { a: 1 }, 'test')).toBe(true);
    expect(store['loadedWorlds']).toBe(JSON.stringify({ a: 1 }));
  });

  it('on QuotaExceededError logs warning and does not throw', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // Temporarily replace global localStorage setItem to throw
    const origSetItem = globalThis.localStorage.setItem;
    globalThis.localStorage.setItem = vi.fn(() => {
      const err = new Error('QuotaExceeded');
      (err as Error & { code?: string }).code = 'QuotaExceededError';
      (err as Error & { name: string }).name = 'QuotaExceededError';
      throw err;
    });

    expect(smPersist('loadedCars', { big: true }, 'bigFile')).toBe(false);
    expect(warnSpy).toHaveBeenCalled();

    globalThis.localStorage.setItem = origSetItem;
    warnSpy.mockRestore();
  });
});

describe('smNormalizeWorldId', () => {
  it('returns editor unchanged', () => {
    expect(smNormalizeWorldId('editor')).toBe('editor');
  });

  it('returns store:foo unchanged', () => {
    expect(smNormalizeWorldId('store:foo')).toBe('store:foo');
  });

  it('returns loaded:x unchanged', () => {
    expect(smNormalizeWorldId('loaded:x')).toBe('loaded:x');
  });

  it('prepends store: to legacy bare filename', () => {
    expect(smNormalizeWorldId('circle.world')).toBe('store:circle.world');
  });
});

describe('smReadActiveCarIds', () => {
  beforeEach(() => {
    for (const k in store) delete store[k];
  });

  it('returns parsed array when stored as JSON array', () => {
    store['store:activeCar'] = JSON.stringify(['store:car1', 'loaded:car2']);
    const ids = smReadActiveCarIds();
    expect(ids).toEqual(['store:car1', 'loaded:car2']);
  });

  it('wraps legacy plain string in array', () => {
    store['store:activeCar'] = 'circle.txt';
    const ids = smReadActiveCarIds();
    expect(ids).toEqual(['store:circle.txt']);
  });

  it('returns empty array when nothing is stored', () => {
    const ids = smReadActiveCarIds();
    expect(ids).toEqual([]);
  });
});

describe('smCountItems', () => {
  it('bestPool with valid JSON array returns count', () => {
    expect(smCountItems('bestPool', '[1,2,3]')).toBe(3);
  });

  it('bestPool with non-parseable value returns null', () => {
    expect(smCountItems('bestPool', 'not-array')).toBe(null);
  });

  it('non-array key returns null', () => {
    expect(smCountItems('editorWorld', '{}')).toBe(null);
  });
});

describe('StoreManager class', () => {
  beforeEach(() => {
    for (const k in store) delete store[k];
  });

  it('getActiveWorldId returns null when unset', () => {
    const mgr = newStoreManager();
    expect(mgr.getActiveWorldId()).toBeNull();
  });

  it('getActiveWorldId returns normalized id', () => {
    store['store:activeWorld'] = 'circle.world';
    const mgr = newStoreManager();
    expect(mgr.getActiveWorldId()).toBe('store:circle.world');
  });

  it('setActiveWorldId stores to localStorage', () => {
    const mgr = newStoreManager();
    mgr.setActiveWorldId('store:test');
    expect(store['store:activeWorld']).toBe('store:test');
  });

  it('getActiveCarIds returns empty array when unset', () => {
    const mgr = newStoreManager();
    expect(mgr.getActiveCarIds()).toEqual([]);
  });

  it('toggleActiveCarId adds new id', () => {
    const mgr = newStoreManager();
    mgr.toggleActiveCarId('store:car1');
    expect(mgr.getActiveCarIds()).toContain('store:car1');
  });

  it('toggleActiveCarId removes existing id', () => {
    const mgr = newStoreManager();
    mgr.toggleActiveCarId('store:car1');
    mgr.toggleActiveCarId('store:car1');
    expect(mgr.getActiveCarIds()).toEqual([]);
  });

  it('getLocalStorageStates returns tracked keys', () => {
    store['bestPool'] = JSON.stringify([1, 2, 3]);
    store['editorWorld'] = '{}';
    const mgr = newStoreManager();
    const states = mgr.getLocalStorageStates();
    expect(states.length).toBe(2);
    const bestPoolEntry = states.find((s) => s.key === 'bestPool');
    expect(bestPoolEntry).toBeDefined();
    expect(bestPoolEntry!.count).toBe(3);
  });

  it('getTrackedKeyCount static', () => {
    expect(StoreManager.getTrackedKeyCount()).toBe(12);
  });

  it('getAllWorlds returns ordered sources', () => {
    const mgr = newStoreManager();
    mgr.addLoadedWorld('test', { markings: ['start'] });
    const worlds = mgr.getAllWorlds();
    const loadedEntries = worlds.filter((w) => w.source === 'loaded');
    expect(loadedEntries.length).toBeGreaterThanOrEqual(1);
    expect(loadedEntries[0].name).toBe('test');
  });

  it('getAllWorlds includes editor world when set', () => {
    const mgr = newStoreManager();
    mgr.setEditorWorld({ markings: ['target'] });
    const worlds = mgr.getAllWorlds();
    const editorEntry = worlds.find((w) => w.source === 'editor');
    expect(editorEntry).toBeDefined();
    expect(editorEntry!.name).toBe('Editor World');
  });

  it('getWorlds returns empty when no store assets loaded', () => {
    const mgr = newStoreManager();
    expect(mgr.getWorlds()).toEqual([]);
  });

  it('getCars returns empty when no store assets loaded', () => {
    const mgr = newStoreManager();
    expect(mgr.getCars()).toEqual([]);
  });

  it('getLoadedWorlds returns empty initially', () => {
    const mgr = newStoreManager();
    expect(mgr.getLoadedWorlds()).toEqual([]);
  });

  it('getLoadedCars returns empty initially', () => {
    const mgr = newStoreManager();
    expect(mgr.getLoadedCars()).toEqual([]);
  });

  it('getEditorWorld returns null when not set', () => {
    const mgr = newStoreManager();
    expect(mgr.getEditorWorld()).toBeNull();
  });

  it('setEditorWorld stores data and returns true', () => {
    const mgr = newStoreManager();
    const data = { foo: 'bar' };
    const result = mgr.setEditorWorld(data);
    expect(result).toBe(true);
    expect(mgr.getEditorWorld()).toEqual(data);
    // Should also be persisted to localStorage
    expect(JSON.parse(store['editorWorld'])).toEqual(data);
  });

  it('getActiveWorld returns the currently active world data', () => {
    const mgr = newStoreManager();
    mgr.addLoadedWorld('test', { markings: ['start'] });
    // The loaded world gets an id like 'loaded:xxxxx'
    const worlds = mgr.getAllWorlds();
    const loadedWorld = worlds.find((w) => w.source === 'loaded')!;
    mgr.setActiveWorldId(loadedWorld.id);
    const active = mgr.getActiveWorld();
    expect(active).toEqual({ markings: ['start'] });
  });

  it('getActiveWorldName returns the active world display name', () => {
    const mgr = newStoreManager();
    mgr.addLoadedWorld('test-name', { markings: ['start'] });
    const worlds = mgr.getAllWorlds();
    const loadedWorld = worlds.find((w) => w.source === 'loaded')!;
    mgr.setActiveWorldId(loadedWorld.id);
    expect(mgr.getActiveWorldName()).toBe('test-name');
  });

  it('getActiveWorld returns null when no active world', () => {
    const mgr = newStoreManager();
    expect(mgr.getActiveWorld()).toBeNull();
  });

  it('getActiveWorldName returns null when no active world', () => {
    const mgr = newStoreManager();
    expect(mgr.getActiveWorldName()).toBeNull();
  });

  it('setActiveCarIds persists ids to localStorage', () => {
    const mgr = newStoreManager();
    mgr.setActiveCarIds(['store:car1', 'loaded:car2']);
    expect(mgr.getActiveCarIds()).toEqual(['store:car1', 'loaded:car2']);
  });

  it('getActiveCars returns active car data objects', () => {
    const mgr = newStoreManager();
    const carData = stubCarInfo();
    mgr.addLoadedCar('test-car', carData);
    const cars = mgr.getAllCars();
    const loadedCar = cars.find((c) => c.source === 'loaded')!;
    mgr.setActiveCarIds([loadedCar.id]);
    const activeCars = mgr.getActiveCars();
    expect(activeCars).toHaveLength(1);
    expect(activeCars[0]).toEqual(carData);
  });

  it('getActiveCar returns first active car', () => {
    const mgr = newStoreManager();
    const carData = stubCarInfo();
    mgr.addLoadedCar('test-car', carData);
    const cars = mgr.getAllCars();
    const loadedCar = cars.find((c) => c.source === 'loaded')!;
    mgr.setActiveCarIds([loadedCar.id]);
    expect(mgr.getActiveCar()).toEqual(carData);
  });

  it('getActiveCar returns null when no active car', () => {
    const mgr = newStoreManager();
    expect(mgr.getActiveCar()).toBeNull();
  });

  it('getActiveCarNames returns display names in order', () => {
    const mgr = newStoreManager();
    mgr.addLoadedCar('car-a', stubCarInfo());
    mgr.addLoadedCar('car-b', stubCarInfo());
    const cars = mgr.getAllCars();
    const loadedCars = cars.filter((c) => c.source === 'loaded');
    mgr.setActiveCarIds([loadedCars[0].id, loadedCars[1].id]);
    const names = mgr.getActiveCarNames();
    expect(names).toHaveLength(2);
    expect(names[0]).toBe('car-a');
    expect(names[1]).toBe('car-b');
  });

  it('getAllCars returns loaded and store cars', () => {
    const mgr = newStoreManager();
    const carData = stubCarInfo();
    mgr.addLoadedCar('test-car', carData);
    const allCars = mgr.getAllCars();
    const loadedEntry = allCars.find((c) => c.source === 'loaded')!;
    expect(loadedEntry.name).toBe('test-car');
    expect(loadedEntry.data).toEqual(carData);
  });

  it('getAllCars returns empty when no cars', () => {
    const mgr = newStoreManager();
    expect(mgr.getAllCars()).toEqual([]);
  });

  it('addLoadedCar adds and returns UnifiedCarEntry', () => {
    const mgr = newStoreManager();
    const carData = stubCarInfo();
    const entry = mgr.addLoadedCar('my-car', carData);
    expect(entry.name).toBe('my-car');
    expect(entry.source).toBe('loaded');
    expect(entry.data).toEqual(carData);
    expect(entry.id).toMatch(/^loaded:/);
    // Should appear in getLoadedCars
    expect(mgr.getLoadedCars()).toHaveLength(1);
    expect(mgr.getLoadedCars()[0].name).toBe('my-car');
  });

  it('setEditorWorld returns false on localStorage quota error', () => {
    const mgr = newStoreManager();
    const origSetItem = globalThis.localStorage.setItem;
    globalThis.localStorage.setItem = vi.fn(() => {
      const err = new Error('QuotaExceeded');
      (err as Error & { code?: string }).code = 'QuotaExceededError';
      (err as Error & { name: string }).name = 'QuotaExceededError';
      throw err;
    });

    const result = mgr.setEditorWorld({ some: 'data' });
    expect(result).toBe(false);
    // In-memory copy should still be updated
    expect(mgr.getEditorWorld()).toEqual({ some: 'data' });

    globalThis.localStorage.setItem = origSetItem;
  });

  it('deleteLocalStorageKey removes tracked key from localStorage', () => {
    const mgr = newStoreManager();
    store['bestPool'] = JSON.stringify([1, 2, 3]);
    mgr.deleteLocalStorageKey('bestPool');
    expect('bestPool' in store).toBe(false);
  });

  it('deleteLocalStorageKey ignores untracked keys', () => {
    const mgr = newStoreManager();
    store['someRandomKey'] = 'value';
    mgr.deleteLocalStorageKey('someRandomKey');
    // Should still exist because it's not tracked
    expect(store['someRandomKey']).toBe('value');
  });
});

describe('StoreManager static methods', () => {
  beforeEach(() => {
    for (const k in store) delete store[k];
  });

  it('getInstance returns null before init', () => {
    expect(StoreManager.getInstance()).toBeNull();
  });

  it('static getActiveWorld returns null before init', () => {
    expect(StoreManager.getActiveWorld()).toBeNull();
  });

  it('static getEditorWorld returns null before init', () => {
    expect(StoreManager.getEditorWorld()).toBeNull();
  });

  it('static getActiveWorldName returns null before init', () => {
    expect(StoreManager.getActiveWorldName()).toBeNull();
  });

  it('static getActiveCarNames returns [] before init', () => {
    expect(StoreManager.getActiveCarNames()).toEqual([]);
  });

  it('static getCars returns [] before init', () => {
    expect(StoreManager.getCars()).toEqual([]);
  });

  it('static getActiveCar returns null before init', () => {
    expect(StoreManager.getActiveCar()).toBeNull();
  });

  it('static getActiveCars returns [] before init', () => {
    expect(StoreManager.getActiveCars()).toEqual([]);
  });

  it('static getAllWorlds returns [] before init', () => {
    expect(StoreManager.getAllWorlds()).toEqual([]);
  });

  it('static getAllCars returns [] before init', () => {
    expect(StoreManager.getAllCars()).toEqual([]);
  });

  it('static getActiveWorldId returns null before init', () => {
    expect(StoreManager.getActiveWorldId()).toBeNull();
  });

  it('static getActiveCarIds returns [] before init', () => {
    expect(StoreManager.getActiveCarIds()).toEqual([]);
  });
});

describe('StoreManager.exportLocalStorageKey', () => {
  let clickSpy: Mock<() => void>;
  let createdAnchor: { href: string; download: string; click: () => void };
  let createObjectURL: ReturnType<typeof vi.fn>;
  let revokeObjectURL: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    for (const k in store) delete store[k];
    clickSpy = vi.fn<() => void>();
    createdAnchor = { href: '', download: '', click: clickSpy };
    createObjectURL = vi.fn(() => 'blob:mock-url');
    revokeObjectURL = vi.fn();

    vi.stubGlobal(
      'Blob',
      class {
        parts: unknown[];
        opts: unknown;
        constructor(parts: unknown[], opts: unknown) {
          this.parts = parts;
          this.opts = opts;
        }
      },
    );
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    vi.stubGlobal('document', {
      createElement: () => createdAnchor,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    // unstubAllGlobals also removes the module-level localStorage mock, so
    // reinstall it for the tests that run afterwards.
    installLocalStorageMock();
  });

  it('triggers a download with the key-named file for an existing key', () => {
    store['bestPool'] = JSON.stringify([1, 2, 3]);
    const mgr = newStoreManager();
    mgr.exportLocalStorageKey('bestPool');

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(createdAnchor.href).toBe('blob:mock-url');
    expect(createdAnchor.download).toBe('bestPool.json');
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
  });

  it('does nothing when the key is absent from localStorage', () => {
    const mgr = newStoreManager();
    mgr.exportLocalStorageKey('missingKey');

    expect(createObjectURL).not.toHaveBeenCalled();
    expect(clickSpy).not.toHaveBeenCalled();
    expect(revokeObjectURL).not.toHaveBeenCalled();
  });
});

describe('StoreManager.getLocalStorageStates edge cases', () => {
  beforeEach(() => {
    for (const k in store) delete store[k];
  });

  it('reports size and null count for non-array keys', () => {
    store['editorWorld'] = '{"a":1}';
    const mgr = newStoreManager();
    const states = mgr.getLocalStorageStates();
    const entry = states.find((s) => s.key === 'editorWorld');
    expect(entry).toBeDefined();
    expect(entry!.size).toBe(store['editorWorld'].length);
    expect(entry!.count).toBeNull();
  });

  it('ignores untracked keys entirely', () => {
    store['notTracked'] = 'x';
    const mgr = newStoreManager();
    const states = mgr.getLocalStorageStates();
    expect(states.some((s) => s.key === 'notTracked')).toBe(false);
  });
});

function mockResponse(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => body,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  } as unknown as Response;
}

describe('StoreManager.init', () => {
  beforeEach(() => {
    for (const k in store) delete store[k];
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    installLocalStorageMock();
  });

  it('continues without store assets when the manifest fetch fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => mockResponse(null, false, 500)),
    );
    vi.resetModules();
    const { StoreManager: Fresh } = await import(
      '../../../ts/store/storeManager.js'
    );
    const mgr = await Fresh.init();
    expect(mgr.getWorlds()).toEqual([]);
    expect(mgr.getCars()).toEqual([]);
  });

  it('loads worlds/cars from the manifest and skips failed fetches', async () => {
    const worldData = {
      ...VALID_WORLD,
      markings: [
        {
          type: 'start',
          center: { x: 0, y: 0 },
          directionVector: { x: 0, y: -1 },
          width: 10,
          height: 10,
        },
      ],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/store/manifest.json') {
          return mockResponse({
            worlds: ['good.world', 'bad.world'],
            cars: ['good.car'],
          });
        }
        if (url === '/store/world/good.world') {
          return mockResponse(JSON.stringify(worldData));
        }
        if (url === '/store/world/bad.world') {
          return mockResponse(null, false, 404);
        }
        if (url === '/store/car/good.car') {
          return mockResponse(JSON.stringify(VALID_CAR));
        }
        throw new Error(`unexpected fetch: ${url}`);
      }),
    );
    vi.resetModules();
    const { StoreManager: Fresh } = await import(
      '../../../ts/store/storeManager.js'
    );
    const mgr = await Fresh.init();
    expect(mgr.getWorlds()).toEqual([
      {
        filename: 'good.world',
        data: worldData,
        hasStartMarker: true,
        hasEndMarker: false,
      },
    ]);
    expect(mgr.getCars()).toEqual([{ filename: 'good.car', data: VALID_CAR }]);
  });

  it('auto-selects the first store world when nothing is active and no editor world exists', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/store/manifest.json') {
          return mockResponse({ worlds: ['first.world'], cars: [] });
        }
        if (url === '/store/world/first.world') {
          return mockResponse(JSON.stringify({ ...VALID_WORLD, markings: [] }));
        }
        throw new Error(`unexpected fetch: ${url}`);
      }),
    );
    vi.resetModules();
    const { StoreManager: Fresh } = await import(
      '../../../ts/store/storeManager.js'
    );
    await Fresh.init();
    expect(store['store:activeWorld']).toBe('store:first.world');
  });

  it('does not auto-select a store world when an editor world already exists', async () => {
    store['editorWorld'] = JSON.stringify({ ...VALID_WORLD, markings: [] });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/store/manifest.json') {
          return mockResponse({ worlds: ['first.world'], cars: [] });
        }
        if (url === '/store/world/first.world') {
          return mockResponse(JSON.stringify({ ...VALID_WORLD, markings: [] }));
        }
        throw new Error(`unexpected fetch: ${url}`);
      }),
    );
    vi.resetModules();
    const { StoreManager: Fresh } = await import(
      '../../../ts/store/storeManager.js'
    );
    await Fresh.init();
    expect(store['store:activeWorld']).toBeUndefined();
  });

  it('migrates the legacy `world` key to `editorWorld` when unset', async () => {
    store['world'] = JSON.stringify({ legacy: true });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => mockResponse(null, false, 500)),
    );
    vi.resetModules();
    const { StoreManager: Fresh } = await import(
      '../../../ts/store/storeManager.js'
    );
    const mgr = await Fresh.init();
    expect(store['world']).toBeUndefined();
    expect(JSON.parse(store['editorWorld'])).toEqual({ legacy: true });
    expect(mgr.getEditorWorld()).toEqual({ legacy: true });
  });

  it('discards the legacy `world` key without overwriting an existing editorWorld', async () => {
    store['world'] = JSON.stringify({ legacy: true });
    store['editorWorld'] = JSON.stringify({ current: true });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => mockResponse(null, false, 500)),
    );
    vi.resetModules();
    const { StoreManager: Fresh } = await import(
      '../../../ts/store/storeManager.js'
    );
    const mgr = await Fresh.init();
    expect(store['world']).toBeUndefined();
    expect(mgr.getEditorWorld()).toEqual({ current: true });
  });

  it('hydrates loadedWorlds and loadedCars from localStorage', async () => {
    store['loadedWorlds'] = JSON.stringify([
      { id: 'loaded:a', name: 'w1', data: VALID_WORLD },
      // A car saved as a world, and a hand-edited entry: both skipped.
      { id: 'loaded:x', name: 'oops.world', data: VALID_CAR },
      { name: 'no id' },
    ]);
    store['loadedCars'] = JSON.stringify([
      { id: 'loaded:b', name: 'c1', data: VALID_CAR },
      {
        id: 'loaded:y',
        name: 'evil.car',
        data: { ...VALID_CAR, maxSpeed: '<img src=x onerror=alert(1)>' },
      },
    ]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => mockResponse(null, false, 500)),
    );
    vi.resetModules();
    const { StoreManager: Fresh } = await import(
      '../../../ts/store/storeManager.js'
    );
    const mgr = await Fresh.init();
    expect(mgr.getLoadedWorlds()).toEqual([
      { id: 'loaded:a', name: 'w1', data: VALID_WORLD },
    ]);
    expect(mgr.getLoadedCars()).toEqual([
      { id: 'loaded:b', name: 'c1', data: VALID_CAR },
    ]);
    // Skipped, not deleted: the Store panel can still export or remove them.
    expect(JSON.parse(store['loadedWorlds'])).toHaveLength(3);
  });

  it('returns the same instance on repeated init() calls', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => mockResponse(null, false, 500)),
    );
    vi.resetModules();
    const { StoreManager: Fresh } = await import(
      '../../../ts/store/storeManager.js'
    );
    const mgr1 = await Fresh.init();
    const mgr2 = await Fresh.init();
    expect(mgr1).toBe(mgr2);
    expect(Fresh.getInstance()).toBe(mgr1);
  });
});

describe('StoreManager: a loaded file that does not fit in storage', () => {
  const realSetItem = (key: string, value: string): void => {
    store[key] = value;
  };

  /** Storage that refuses the big loaded-asset lists but accepts small keys. */
  function refuseLoadedAssetWrites(): void {
    globalThis.localStorage.setItem = (key: string, value: string) => {
      if (key === 'loadedWorlds' || key === 'loadedCars') {
        const err = new Error('quota');
        err.name = 'QuotaExceededError';
        throw err;
      }
      realSetItem(key, value);
    };
  }

  beforeEach(() => {
    for (const k in store) delete store[k];
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    globalThis.localStorage.setItem = realSetItem;
    vi.restoreAllMocks();
  });

  it('reports persisted: true when the file was stored', () => {
    const mgr = newStoreManager();
    expect(mgr.addLoadedWorld('small.world', {}).persisted).toBe(true);
    expect(mgr.addLoadedCar('small.car', stubCarInfo()).persisted).toBe(true);
  });

  it('keeps a session-only world selectable without storing its id', () => {
    store['store:activeWorld'] = 'store:circle.world';
    const mgr = newStoreManager();
    refuseLoadedAssetWrites();

    const entry = mgr.addLoadedWorld('huge.world', { big: true });
    expect(entry.persisted).toBe(false);

    mgr.setActiveWorldId(entry.id);
    // Usable now…
    expect(mgr.getActiveWorldId()).toBe(entry.id);
    expect(mgr.getActiveWorld()).toEqual({ big: true });
    // …but a reload must not find an id that points at nothing.
    expect(store['store:activeWorld']).toBe('store:circle.world');
    expect(newStoreManager().getActiveWorldId()).toBe('store:circle.world');
  });

  it('selecting a stored world again clears the session-only selection', () => {
    const mgr = newStoreManager();
    refuseLoadedAssetWrites();
    const entry = mgr.addLoadedWorld('huge.world', {});
    mgr.setActiveWorldId(entry.id);

    mgr.setActiveWorldId('store:circle.world');

    expect(mgr.getActiveWorldId()).toBe('store:circle.world');
    expect(store['store:activeWorld']).toBe('store:circle.world');
  });

  it('stores only the car ids that survive a reload', () => {
    const mgr = newStoreManager();
    refuseLoadedAssetWrites();
    const entry = mgr.addLoadedCar('huge.car', stubCarInfo());
    expect(entry.persisted).toBe(false);

    mgr.setActiveCarIds(['store:a.car', entry.id]);

    expect(mgr.getActiveCarIds()).toEqual(['store:a.car', entry.id]);
    expect(JSON.parse(store['store:activeCar'])).toEqual(['store:a.car']);

    mgr.toggleActiveCarId(entry.id);
    expect(mgr.getActiveCarIds()).toEqual(['store:a.car']);
  });
});

describe('StoreManager: bundled world bodies are fetched on demand', () => {
  const world = (roads: number, markings: string[] = []): object => ({
    graph: {
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      segments: Array.from({ length: roads }, () => ({
        p1: { x: 0, y: 0 },
        p2: { x: 10, y: 0 },
      })),
    },
    markings: markings.map((type) => ({
      type,
      center: { x: 0, y: 0 },
      directionVector: { x: 0, y: -1 },
      width: 10,
      height: 10,
    })),
  });

  const MANIFEST = {
    worlds: [
      {
        file: 'small.world',
        bytes: 100,
        roads: 2,
        hasStart: true,
        hasTarget: false,
      },
      {
        file: 'city.world',
        bytes: 9000000,
        roads: 500,
        hasStart: true,
        hasTarget: true,
      },
      {
        file: 'empty.world',
        bytes: 40,
        roads: 0,
        hasStart: false,
        hasTarget: false,
      },
    ],
    cars: ['good.car'],
  };

  const BODIES: Record<string, unknown> = {
    '/store/world/small.world': world(2, ['start']),
    '/store/world/city.world': world(3, ['start', 'target']),
    '/store/world/empty.world': world(0),
  };

  /** A fresh StoreManager class over a fetch that records every URL. */
  async function freshStore(
    bodies: Record<string, unknown> = BODIES,
    manifest: unknown = MANIFEST,
  ): Promise<{
    Fresh: typeof StoreManager;
    requested: string[];
    worldRequests: () => string[];
  }> {
    const requested: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        requested.push(url);
        if (url === '/store/manifest.json') return mockResponse(manifest);
        if (url === '/store/car/good.car') {
          return mockResponse(JSON.stringify(VALID_CAR));
        }
        if (url in bodies) return mockResponse(JSON.stringify(bodies[url]));
        return mockResponse(null, false, 404);
      }),
    );
    vi.resetModules();
    const { StoreManager: Fresh } = await import(
      '../../../ts/store/storeManager.js'
    );
    return {
      Fresh,
      requested,
      worldRequests: () => requested.filter((u) => u.includes('/world/')),
    };
  }

  beforeEach(() => {
    for (const k in store) delete store[k];
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    installLocalStorageMock();
  });

  it('init fetches the manifest and the cars, and no world', async () => {
    const { Fresh, requested } = await freshStore();
    const mgr = await Fresh.init();

    expect(requested).toEqual(['/store/manifest.json', '/store/car/good.car']);
    expect(mgr.getCars()).toEqual([{ filename: 'good.car', data: VALID_CAR }]);
  });

  it('lists every bundled world from the manifest alone', async () => {
    const { Fresh, worldRequests } = await freshStore();
    const mgr = await Fresh.init();

    expect(mgr.getAllWorlds()).toEqual([
      {
        id: 'store:small.world',
        name: 'small.world',
        source: 'store',
        hasStartMarker: true,
        hasEndMarker: false,
        roadCount: 2,
        bytes: 100,
      },
      {
        id: 'store:city.world',
        name: 'city.world',
        source: 'store',
        hasStartMarker: true,
        hasEndMarker: true,
        roadCount: 500,
        bytes: 9000000,
      },
      {
        id: 'store:empty.world',
        name: 'empty.world',
        source: 'store',
        hasStartMarker: false,
        hasEndMarker: false,
        roadCount: 0,
        bytes: 40,
      },
    ]);
    expect(mgr.getWorlds().map((w) => w.data)).toEqual([null, null, null]);
    expect(worldRequests()).toEqual([]);
  });

  it('auto-selects the first listed world without fetching it', async () => {
    const { Fresh, worldRequests } = await freshStore();
    const mgr = await Fresh.init();

    expect(store['store:activeWorld']).toBe('store:small.world');
    expect(mgr.getActiveWorldName()).toBe('small.world');
    // Listed and selected, but the body is not in memory yet.
    expect(mgr.getActiveWorld()).toBeNull();
    expect(worldRequests()).toEqual([]);
  });

  it('initWithActiveWorld fetches only the selected world', async () => {
    store['store:activeWorld'] = 'store:city.world';
    const { Fresh, worldRequests } = await freshStore();
    const mgr = await Fresh.initWithActiveWorld();

    expect(worldRequests()).toEqual(['/store/world/city.world']);
    expect(mgr.getActiveWorld()).toEqual(BODIES['/store/world/city.world']);
    expect(Fresh.getActiveWorld()).toBe(mgr.getActiveWorld());
    expect(mgr.getWorldData('store:small.world')).toBeNull();
  });

  it('initWithActiveWorld fetches nothing when the editor world is selected', async () => {
    store['editorWorld'] = JSON.stringify(VALID_WORLD);
    store['store:activeWorld'] = 'editor';
    const { Fresh, worldRequests } = await freshStore();
    const mgr = await Fresh.initWithActiveWorld();

    expect(worldRequests()).toEqual([]);
    expect(mgr.getActiveWorld()).toEqual(VALID_WORLD);
  });

  it('loadWorldData fetches a body once and then answers from memory', async () => {
    const { Fresh, worldRequests } = await freshStore();
    const mgr = await Fresh.init();

    const first = await mgr.loadWorldData('store:city.world');
    const second = await mgr.loadWorldData('store:city.world');
    const viaStatic = await Fresh.loadWorldData('store:city.world');

    expect(first).toEqual(BODIES['/store/world/city.world']);
    expect(second).toBe(first);
    expect(viaStatic).toBe(first);
    expect(mgr.getWorldData('store:city.world')).toBe(first);
    expect(worldRequests()).toEqual(['/store/world/city.world']);
  });

  it('two callers asking at once share one request', async () => {
    const { Fresh, worldRequests } = await freshStore();
    const mgr = await Fresh.init();

    const [a, b] = await Promise.all([
      mgr.loadWorldData('store:city.world'),
      mgr.loadWorldData('store:city.world'),
    ]);

    expect(a).toBe(b);
    expect(worldRequests()).toEqual(['/store/world/city.world']);
  });

  it('the fetched body corrects a manifest that is out of date', async () => {
    const { Fresh } = await freshStore();
    const mgr = await Fresh.init();
    const before = mgr.getAllWorlds().find((w) => w.id === 'store:city.world');
    expect(before?.roadCount).toBe(500);

    const entry = await mgr.loadWorldEntry('store:city.world');

    expect(entry).toMatchObject({
      id: 'store:city.world',
      name: 'city.world',
      source: 'store',
      hasStartMarker: true,
      hasEndMarker: true,
      roadCount: 3,
      data: BODIES['/store/world/city.world'],
    });
    const after = mgr.getAllWorlds().find((w) => w.id === 'store:city.world');
    expect(after?.roadCount).toBe(3);
  });

  it('a world that cannot be fetched is null, and can be asked for again', async () => {
    const bodies = { ...BODIES };
    delete bodies['/store/world/city.world'];
    const { Fresh, worldRequests } = await freshStore(bodies);
    const mgr = await Fresh.init();

    expect(await mgr.loadWorldData('store:city.world')).toBeNull();
    expect(await mgr.loadWorldEntry('store:city.world')).toBeNull();
    expect(mgr.getWorldData('store:city.world')).toBeNull();
    // Still listed: the failure may be the network, not the file.
    expect(mgr.getAllWorlds().map((w) => w.id)).toContain('store:city.world');

    bodies['/store/world/city.world'] = world(1);
    expect(await mgr.loadWorldData('store:city.world')).toEqual(world(1));
    expect(worldRequests()).toHaveLength(3);
  });

  it('a file that is not a world is refused, not kept', async () => {
    const { Fresh } = await freshStore({
      ...BODIES,
      '/store/world/city.world': VALID_CAR,
    });
    const mgr = await Fresh.init();

    expect(await mgr.loadWorldData('store:city.world')).toBeNull();
    expect(mgr.getWorldData('store:city.world')).toBeNull();
  });

  it('a rejected fetch is null, not a throw', async () => {
    const { Fresh } = await freshStore();
    const mgr = await Fresh.init();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );

    await expect(mgr.loadWorldData('store:city.world')).resolves.toBeNull();
  });

  it('an unknown id is null and fetches nothing', async () => {
    const { Fresh, worldRequests } = await freshStore();
    const mgr = await Fresh.init();

    expect(await mgr.loadWorldData('store:nope.world')).toBeNull();
    expect(await mgr.loadWorldData('loaded:nope')).toBeNull();
    expect(await mgr.loadWorldEntry('nope')).toBeNull();
    expect(worldRequests()).toEqual([]);
  });

  it('loaded and editor worlds are always in memory, with their rows', async () => {
    store['editorWorld'] = JSON.stringify(world(4, ['target']));
    const { Fresh, worldRequests } = await freshStore();
    const mgr = await Fresh.init();
    const loaded = mgr.addLoadedWorld('mine.world', world(1, ['start']));

    expect(loaded.roadCount).toBe(1);
    expect(mgr.getWorldData(loaded.id)).toEqual(world(1, ['start']));
    expect(await mgr.loadWorldData('editor')).toEqual(world(4, ['target']));
    expect(mgr.getAllWorlds().slice(0, 2)).toEqual([
      {
        id: loaded.id,
        name: 'mine.world',
        source: 'loaded',
        hasStartMarker: true,
        hasEndMarker: false,
        roadCount: 1,
      },
      {
        id: 'editor',
        name: 'Editor World',
        source: 'editor',
        hasStartMarker: false,
        hasEndMarker: true,
        roadCount: 4,
      },
    ]);
    expect(await mgr.loadWorldEntry(loaded.id)).toMatchObject({
      id: loaded.id,
      data: world(1, ['start']),
    });
    expect(worldRequests()).toEqual([]);
  });

  it('a world the manifest only names is fetched at init, as before', async () => {
    const { Fresh, worldRequests } = await freshStore(BODIES, {
      worlds: [
        'small.world',
        { file: 'city.world', hasStart: true, hasTarget: true },
        'missing.world',
      ],
      cars: [],
    });
    const mgr = await Fresh.init();

    expect(worldRequests().sort()).toEqual([
      '/store/world/missing.world',
      '/store/world/small.world',
    ]);
    // The named world that failed is dropped; the described one is listed.
    expect(mgr.getAllWorlds().map((w) => w.id)).toEqual([
      'store:small.world',
      'store:city.world',
    ]);
    expect(mgr.getWorldData('store:small.world')).toEqual(
      BODIES['/store/world/small.world'],
    );
    expect(mgr.getAllWorlds()[0]).toMatchObject({
      hasStartMarker: true,
      hasEndMarker: false,
      roadCount: 2,
    });
  });

  it('static loaders answer null before init', async () => {
    vi.resetModules();
    const { StoreManager: Fresh } = await import(
      '../../../ts/store/storeManager.js'
    );
    expect(await Fresh.loadWorldData('store:city.world')).toBeNull();
    expect(await Fresh.loadWorldEntry('store:city.world')).toBeNull();
    expect(await Fresh.loadActiveWorld()).toBeNull();
  });
});
