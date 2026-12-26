import { beforeAll, describe, expect, it } from 'vitest';
import { setupImageMock } from '../../helpers/setupImageMock.js';
import { Graph } from '../../../ts/math/graph/graph.js';
import type { OsmData } from '../../../ts/math/osm-importer/osm.js';
import { Osm } from '../../../ts/math/osm-importer/osm.js';
import { dot } from '../../../ts/math/utils.js';
import { drainGenerator } from '../../../ts/world/generation/generationProgress.js';
import { applyOsmGen } from '../../../ts/world/osmImport.js';
import { World } from '../../../ts/world/world.js';

/**
 * A two-way street from west to east that ends at a main road from south to
 * north, with a sign before the junction, a light, a crossing and a house.
 */
const node = (id: number, lon: number, lat: number, highway?: string) => ({
  type: 'node' as const,
  id,
  lon: 34.5 + lon / 1000,
  lat: 31.6 + lat / 1000,
  ...(highway && { tags: { highway } }),
});
const way = (id: number, nodes: number[], tags: Record<string, string>) => ({
  type: 'way' as const,
  id,
  nodes,
  tags,
});
const town = (extra: unknown[] = []): OsmData =>
  ({
    elements: [
      node(1, 0, 2),
      node(2, 1, 2, 'crossing'),
      node(3, 3, 2, 'give_way'),
      node(4, 4, 2),
      node(5, 4, 0),
      node(6, 4, 3, 'traffic_signals'),
      node(7, 4, 5),
      way(10, [1, 2, 3, 4], { highway: 'residential' }),
      way(11, [5, 4, 6, 7], { highway: 'secondary' }),
      ...extra,
    ],
  }) as OsmData;
const HOUSE = [
  node(20, 1, 2.5),
  node(21, 1.2, 2.5),
  node(22, 1.2, 2.7),
  way(23, [20, 21, 22, 20], { building: 'yes', 'addr:housenumber': '7' }),
];

const importInto = (world: World, data: OsmData): number[] => [
  ...applyOsmGen(world, Osm.parseRoads(data)),
];
const emptyWorld = (): World => new World(new Graph([], []));

describe('applyOsmGen', () => {
  beforeAll(setupImageMock);

  it('fills the world with roads, signs and houses', () => {
    const world = emptyWorld();
    const { markings } = world;
    importInto(world, town(HOUSE));
    expect(world.graph.segments).toHaveLength(6);
    // The same array: the traffic lights read theirs from it.
    expect(world.markings).toBe(markings);
    expect(markings.map(({ type }) => type).sort()).toEqual([
      'crossing',
      'light',
      'yield',
    ]);
    expect(world.buildingSource).toBe('osm');
    expect(world.buildings).toHaveLength(1);
    expect(world.buildings[0].houseNumber).toBe('7');
  });

  it('puts a sign on the lane that drives into the junction', () => {
    const world = emptyWorld();
    importInto(world, town());
    const sign = world.markings.find(({ type }) => type === 'yield')!;
    const { p1, p2 } = world.graph.segments[2];
    // It faces east, like the street, and stands on its right: south.
    expect(
      dot(sign.directionVector, world.graph.segments[2].directionVector()),
    ).toBeGreaterThan(0.99);
    expect(sign.center.y).toBeGreaterThan(Math.max(p1.y, p2.y));
  });

  it('leaves out a light that no traffic reaches', () => {
    const world = emptyWorld();
    const cut = [
      node(30, 6, 0, 'traffic_signals'),
      node(31, 7, 0),
      node(32, 8, 0, 'traffic_signals'),
      way(33, [30, 31, 32], { highway: 'secondary', oneway: 'yes' }),
    ];
    importInto(world, town(cut));
    // The one at the end of the one-way road stays, the one at its start not.
    const lights = world.markings.filter(({ type }) => type === 'light');
    expect(lights).toHaveLength(2);
  });

  it('replaces what was there, and lets houses be generated without data', () => {
    const world = emptyWorld();
    importInto(world, town(HOUSE));
    importInto(world, town());
    expect(world.markings).toHaveLength(3);
    expect(world.buildings).toEqual([]);
    expect(world.buildingSource).toBe('generated');
  });

  it('pauses now and then among many signs', () => {
    const nodes = Array.from({ length: 50 }, (_, i) =>
      node(100 + i, 10 + i, 0, 'crossing'),
    );
    const street = way(
      99,
      nodes.map(({ id }) => id),
      { highway: 'residential' },
    );
    const progress = importInto(emptyWorld(), town([...nodes, street]));
    expect(progress.length).toBeGreaterThanOrEqual(3);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(progress.at(-1)).toBeLessThanOrEqual(1);
  });

  it('makes a world that is saved and loaded with short coordinates', () => {
    const world = emptyWorld();
    drainGenerator(applyOsmGen(world, Osm.parseRoads(town(HOUSE))));
    const saved = JSON.parse(JSON.stringify(world)) as ReturnType<
      World['toJSON']
    > & { graph: { points: { x: number; y: number }[] } };
    for (const { x, y } of saved.graph.points) {
      expect([x, y]).toEqual([+x.toFixed(2), +y.toFixed(2)]);
    }
    const loaded = World.load(saved as never);
    expect(loaded.graph.hash()).toBe(world.graph.hash());
    expect(loaded.markings).toHaveLength(3);
    expect(loaded.buildingSource).toBe('osm');
  });
});
