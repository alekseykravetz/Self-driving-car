/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  WORLD_SCHEMA_VERSION,
  parseWorldInfo,
} from '../../../ts/world/worldSchema.js';
import { parseCarInfo } from '../../../ts/car/carSchema.js';
import {
  loadWorld,
  loadWorldOrEmpty,
} from '../../../ts/world/loader/loadWorld.js';
import { World } from '../../../ts/world/world.js';
import { setupImageMock } from '../../helpers/setupImageMock.js';

// The bundled assets, read as text by Vite (the project has no Node types).
const rawFiles = (files: Record<string, string>): [string, string][] =>
  Object.entries(files).map(([path, text]) => [path.split('/').pop()!, text]);
const WORLD_FILES = rawFiles(
  import.meta.glob<string>('../../../store/world/*.world', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
);
const CAR_FILES = rawFiles(
  import.meta.glob<string>('../../../store/car/*.car', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
);
const bundledWorld = (name: string): unknown =>
  JSON.parse(WORLD_FILES.find(([file]) => file === name)![1]);

const MARKING = {
  type: 'stop',
  center: { x: 50, y: 0 },
  directionVector: { x: 1, y: 0 },
  width: 50,
  height: 25,
};

/** A small but complete saved world: one road with one stop marking. */
function validWorld(): Record<string, unknown> {
  return {
    version: WORLD_SCHEMA_VERSION,
    graph: {
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      segments: [{ p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } }],
    },
    roadWidth: 100,
    roadRoundness: 10,
    buildingWidth: 150,
    buildingMinLength: 150,
    spacing: 50,
    treeSize: 160,
    zoom: 1,
    offset: { x: 0, y: 0 },
    markings: [MARKING],
    corridors: [],
    decoration: { trees: [], buildings: [] },
  };
}

const errorOf = (raw: unknown): string => {
  const result = parseWorldInfo(raw);
  return result.ok ? '' : result.error;
};

describe('parseWorldInfo', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('accepts a valid world', () => {
    const result = parseWorldInfo(validWorld());
    expect(result.ok).toBe(true);
  });

  it('accepts the oldest saves, which carry no version', () => {
    const world = validWorld();
    delete world.version;
    expect(parseWorldInfo(world).ok).toBe(true);
  });

  it.each([
    ['null', null],
    ['a string', 'world'],
    ['an array', []],
    ['a number', 3],
  ])('refuses %s', (_name, raw) => {
    expect(errorOf(raw)).toMatch(/JSON object/);
  });

  it('refuses an empty object', () => {
    expect(errorOf({})).toMatch(/no road graph/);
  });

  it('names a car file for what it is', () => {
    const car: unknown = JSON.parse(CAR_FILES[0][1]);
    expect(errorOf(car)).toMatch(/car file/);
  });

  it('names raw OpenStreetMap data for what it is', () => {
    const osm = { version: 0.6, elements: [{ type: 'node', id: 1 }] };
    expect(errorOf(osm)).toMatch(/OpenStreetMap/);
  });

  it('refuses a world saved by a newer version instead of migrating it', () => {
    const world = { ...validWorld(), version: WORLD_SCHEMA_VERSION + 1 };
    expect(errorOf(world)).toMatch(/newer version/);
  });

  it.each([
    [
      'points that are not points',
      { points: [{ x: 'a', y: 0 }], segments: [] },
    ],
    ['no segment list', { points: [] }],
    ['a segment without endpoints', { points: [], segments: [{ p1: null }] }],
    ['NaN coordinates', { points: [{ x: NaN, y: 0 }], segments: [] }],
  ])('refuses a graph with %s', (_name, graph) => {
    expect(errorOf({ ...validWorld(), graph })).toMatch(/road graph/);
  });

  it.each([
    ['roadWidth', '100'],
    ['zoom', null],
    ['treeSize', Infinity],
  ])('refuses a non-numeric %s', (field, value) => {
    expect(errorOf({ ...validWorld(), [field]: value })).toContain(field);
  });

  it('refuses malformed offset, lists and decoration', () => {
    expect(errorOf({ ...validWorld(), offset: [0, 0] })).toContain('offset');
    expect(errorOf({ ...validWorld(), markings: {} })).toContain('markings');
    expect(errorOf({ ...validWorld(), decoration: [] })).toContain(
      'decoration',
    );
  });

  it('drops unusable markings but keeps the world and the good ones', () => {
    const world = {
      ...validWorld(),
      markings: [
        MARKING,
        { ...MARKING, type: 'teleporter' },
        { type: 'stop' },
        null,
      ],
    };
    const result = parseWorldInfo(world);
    expect(result.ok && result.value.markings).toEqual([MARKING]);
    // The caller's object is not modified.
    expect(world.markings).toHaveLength(4);
  });
});

describe('parseCarInfo', () => {
  const CAR = {
    maxSpeed: 3,
    friction: 0.05,
    acceleration: 0.2,
    width: 30,
    height: 50,
    sensor: { rayCount: 5, raySpread: 1.57, rayLength: 150, rayOffset: 0 },
  };
  const errorOfCar = (raw: unknown): string => {
    const result = parseCarInfo(raw);
    return result.ok ? '' : result.error;
  };

  it('accepts a car without a brain or optional fields', () => {
    expect(parseCarInfo(CAR)).toEqual({ ok: true, value: CAR });
  });

  it('accepts optional fields and a well-formed brain', () => {
    const car = {
      ...CAR,
      hiddenLayers: [6, 4],
      physicsModel: 'realistic',
      sensor: { ...CAR.sensor, stateAware: true },
      brain: {
        levels: [
          { inputs: [0, 0], outputs: [0], biases: [0.1], weights: [[1], [-1]] },
        ],
      },
    };
    expect(parseCarInfo(car).ok).toBe(true);
  });

  it('refuses a number given as text (it would reach the page as markup)', () => {
    const car = { ...CAR, maxSpeed: '<img src=x onerror=alert(1)>' };
    expect(errorOfCar(car)).toContain('maxSpeed');
  });

  it.each([
    ['an empty object', {}, /maxSpeed/],
    ['a world file', { ...CAR, graph: { points: [] } }, /world file/],
    ['no sensor', { ...CAR, sensor: undefined }, /sensor/],
    [
      'a fractional ray count',
      { ...CAR, sensor: { ...CAR.sensor, rayCount: 2.5 } },
      /rayCount/,
    ],
    [
      'a negative ray count',
      { ...CAR, sensor: { ...CAR.sensor, rayCount: -1 } },
      /rayCount/,
    ],
    ['bad hidden layers', { ...CAR, hiddenLayers: [6, 0] }, /hiddenLayers/],
    ['an unknown physics model', { ...CAR, physicsModel: 'warp' }, /physics/],
    ['a brain that is not a network', { ...CAR, brain: [] }, /brain/],
    [
      'a brain with text weights',
      {
        ...CAR,
        brain: {
          levels: [
            { inputs: [0], outputs: [0], biases: [0], weights: [['x']] },
          ],
        },
      },
      /brain/,
    ],
  ])('refuses %s', (_name, raw, pattern) => {
    expect(errorOfCar(raw)).toMatch(pattern);
  });
});

describe('bundled assets', () => {
  it('finds the bundled files', () => {
    expect(CAR_FILES.length).toBeGreaterThanOrEqual(8);
    expect(WORLD_FILES.length).toBeGreaterThanOrEqual(6);
  });

  it.each(CAR_FILES)('car %s passes the validator', (_file, text) => {
    const result = parseCarInfo(JSON.parse(text));
    expect(result.ok ? '' : result.error).toBe('');
  });

  it.each(WORLD_FILES)('world %s passes the validator', (_file, text) => {
    const result = parseWorldInfo(JSON.parse(text));
    expect(result.ok ? '' : result.error).toBe('');
  });
});

describe('loadWorld / loadWorldOrEmpty', () => {
  beforeEach(() => {
    setupImageMock();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds a live world from a valid file', () => {
    const result = loadWorld(validWorld());
    expect(result.ok && result.value.graph.segments).toHaveLength(1);
    expect(result.ok && result.value.markings).toHaveLength(1);
  });

  it('a small bundled world loads and keeps every marking', () => {
    const raw = bundledWorld('circle.world') as { markings?: unknown[] };
    const result = loadWorld(raw);
    expect(result.ok).toBe(true);
    expect(result.ok && result.value.markings.length).toBe(
      raw.markings?.length ?? 0,
    );
  });

  it('reports instead of throwing when rebuilding fails', () => {
    vi.spyOn(World, 'load').mockImplementation(() => {
      throw new Error('boom');
    });
    expect(loadWorld(validWorld())).toEqual({
      ok: false,
      error: expect.stringContaining('damaged'),
    });
  });

  it('loadWorldOrEmpty: no world gives an empty one without a report', () => {
    const report = vi.fn();
    expect(loadWorldOrEmpty(null, report).graph.segments).toHaveLength(0);
    expect(report).not.toHaveBeenCalled();
  });

  it('loadWorldOrEmpty: a bad world gives an empty one and says why', () => {
    const report = vi.fn();
    const world = loadWorldOrEmpty({ elements: [] }, report);
    expect(world).toBeInstanceOf(World);
    expect(world.graph.segments).toHaveLength(0);
    expect(report).toHaveBeenCalledWith(
      expect.stringContaining('OpenStreetMap'),
    );
  });
});

describe('World.load versions', () => {
  beforeEach(() => {
    setupImageMock();
  });

  it('throws on a newer format rather than treating it as legacy', () => {
    const world = { ...validWorld(), version: WORLD_SCHEMA_VERSION + 1 };
    expect(() => World.load(world as unknown as World)).toThrow(/newer/);
  });

  it('flips marking directions only for saves older than v3', () => {
    const current = World.load(validWorld() as unknown as World);
    const legacy = World.load({
      ...validWorld(),
      version: 2,
    } as unknown as World);
    expect(current.markings[0].directionVector.x).toBeCloseTo(1);
    expect(legacy.markings[0].directionVector.x).toBeCloseTo(-1);
  });

  it('keeps defaults for parameters a file omits', () => {
    const { roadWidth, zoom, ...rest } = validWorld();
    void roadWidth;
    void zoom;
    const defaults = World.load({
      graph: { points: [], segments: [] },
    } as unknown as World);
    const loaded = World.load(rest as unknown as World);
    expect(loaded.roadWidth).toBe(defaults.roadWidth);
    expect(loaded.zoom).toBe(defaults.zoom);
    expect(Number.isFinite(loaded.roadWidth)).toBe(true);
  });
});
