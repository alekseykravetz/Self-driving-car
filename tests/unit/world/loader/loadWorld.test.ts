/**
 * Loading a world in time slices (roadmap item 40): `World.loadGen` is
 * `World.load` as a generator, `prebuildWorld` pumps it without blocking and
 * the next `loadWorld` / `loadWorldOrEmpty` with the same data gets the
 * finished world at once.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Graph } from '../../../../ts/math/graph/graph.js';
import { Point } from '../../../../ts/math/primitives/point.js';
import { Segment } from '../../../../ts/math/primitives/segment.js';
import { drainGenerator } from '../../../../ts/world/generation/generationProgress.js';
import {
  loadWorld,
  loadWorldOrEmpty,
  prebuildWorld,
} from '../../../../ts/world/loader/loadWorld.js';
import { Start } from '../../../../ts/world/markings/start.js';
import { World } from '../../../../ts/world/world.js';
import { setupImageMock } from '../../../helpers/setupImageMock.js';

/** A saved k×k street grid with a start marking, buildings and trees. */
function savedGrid(k = 5): object {
  const points: Point[] = [];
  for (let row = 0; row < k; row++) {
    for (let col = 0; col < k; col++) {
      points.push(new Point(col * 400, row * 400));
    }
  }
  const segments: Segment[] = [];
  for (let row = 0; row < k; row++) {
    for (let col = 0; col < k; col++) {
      const here = points[row * k + col];
      if (col + 1 < k)
        segments.push(new Segment(here, points[row * k + col + 1]));
      if (row + 1 < k)
        segments.push(new Segment(here, points[(row + 1) * k + col]));
    }
  }
  const world = new World(new Graph(points, segments));
  world.generate();
  world.markings.push(new Start(new Point(200, 0), new Point(1, 0), 50, 25));
  return JSON.parse(JSON.stringify(world.toJSON())) as object;
}

/** Everything a load derives, in a comparable form. */
function fingerprint(world: World): unknown {
  const polygon = (p: { points: Point[] }): number[] =>
    p.points.flatMap((point) => [point.x, point.y]);
  const segment = (s: Segment): number[] => [s.p1.x, s.p1.y, s.p2.x, s.p2.y];
  return {
    saved: JSON.parse(JSON.stringify(world.toJSON())) as unknown,
    envelopes: world.envelopes.map((e) => polygon(e.polygon)),
    roadBorders: world.roadBorders.map(segment),
    laneGuides: world.laneGuides.map(segment),
  };
}

describe('World.loadGen', () => {
  beforeEach(() => setupImageMock());

  it('drained, builds the same world as World.load', () => {
    const saved = savedGrid();
    const sync = World.load(saved as World);
    const sliced = drainGenerator(World.loadGen(saved as World));

    expect(sync.roadBorders.length).toBeGreaterThan(0);
    expect(fingerprint(sliced)).toEqual(fingerprint(sync));
  });

  it('yields progress fractions from 0 to 1 that never go back', () => {
    const fractions: number[] = [];
    const gen = World.loadGen(savedGrid() as World);
    let step = gen.next();
    while (!step.done) {
      fractions.push(step.value);
      step = gen.next();
    }

    expect(fractions.length).toBeGreaterThan(1);
    expect(Math.min(...fractions)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...fractions)).toBeLessThanOrEqual(1);
    for (let i = 1; i < fractions.length; i++) {
      expect(fractions[i]).toBeGreaterThanOrEqual(fractions[i - 1]);
    }
    expect(step.value).toBeInstanceOf(World);
  });

  it('refuses a newer format before doing any work, like World.load', () => {
    const newer = { ...savedGrid(), version: 9999 };
    expect(() => World.load(newer as World)).toThrow(/newer/);
    expect(() => World.loadGen(newer as World).next()).toThrow(/newer/);
  });
});

describe('prebuildWorld', () => {
  beforeEach(() => setupImageMock());
  afterEach(() => vi.restoreAllMocks());

  it('builds the same world as a synchronous load', async () => {
    const saved = savedGrid();
    const expected = fingerprint(World.load(saved as World));

    expect(await prebuildWorld(saved)).toBe(true);
    const loaded = loadWorld(saved);

    expect(loaded.ok).toBe(true);
    if (loaded.ok) expect(fingerprint(loaded.value)).toEqual(expected);
  });

  it('makes the next load of the same data return without rebuilding', async () => {
    const saved = savedGrid();
    await prebuildWorld(saved);
    const build = vi.spyOn(World, 'loadGen');

    const world = loadWorldOrEmpty(saved);

    expect(build).not.toHaveBeenCalled();
    expect(world.roadBorders.length).toBeGreaterThan(0);
  });

  it('hands the prebuilt world out once: a second load builds its own', async () => {
    const saved = savedGrid();
    await prebuildWorld(saved);

    const first = loadWorldOrEmpty(saved);
    const second = loadWorldOrEmpty(saved);

    expect(second).not.toBe(first);
    expect(fingerprint(second)).toEqual(fingerprint(first));
  });

  it('is keyed by the data object: an equal copy is not served from it', async () => {
    const saved = savedGrid();
    await prebuildWorld(saved);
    const build = vi.spyOn(World, 'loadGen');

    loadWorldOrEmpty(JSON.parse(JSON.stringify(saved)));

    expect(build).toHaveBeenCalledTimes(1);
  });

  it('reports progress as fractions between 0 and 1', async () => {
    const fractions: number[] = [];
    await prebuildWorld(savedGrid(), (fraction) => fractions.push(fraction));

    expect(fractions.length).toBeGreaterThan(0);
    expect(Math.min(...fractions)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...fractions)).toBeLessThanOrEqual(1);
  });

  it('yields to the browser between slices of a long build', async () => {
    // Every clock read is 20 ms later than the last: each chunk overruns the
    // 12 ms budget, so the build must give the browser a turn after each.
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 20));
    const timeouts = vi.spyOn(globalThis, 'setTimeout');

    expect(await prebuildWorld(savedGrid())).toBe(true);

    expect(timeouts.mock.calls.length).toBeGreaterThan(1);
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a string', 'world'],
    ['an object that is not a world', { key: 'value' }],
  ])('keeps nothing and does not throw for %s', async (_name, raw) => {
    const report = vi.fn();
    expect(await prebuildWorld(raw)).toBe(false);

    // The later synchronous load reports exactly as without a prebuild.
    const world = loadWorldOrEmpty(raw, report);
    expect(world).toBeInstanceOf(World);
    expect(world.graph.segments).toHaveLength(0);
    expect(report).toHaveBeenCalledTimes(
      raw === null || raw === undefined ? 0 : 1,
    );
  });

  it('keeps nothing when the build throws (a newer format)', async () => {
    const newer = { ...savedGrid(), version: 9999 };
    const report = vi.fn();

    expect(await prebuildWorld(newer)).toBe(false);
    loadWorldOrEmpty(newer, report);

    expect(report).toHaveBeenCalledTimes(1);
  });
});
