/** `npm run import:city` (`scripts/import-city.mjs`), without the network. */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  buildCity,
  checkCity,
  cityQuery,
} from '../../../scripts/import-city.mjs';
import { setupImageMock } from '../../helpers/setupImageMock.js';
import { Graph } from '../../../ts/math/graph/graph.js';
import { Osm } from '../../../ts/math/osm-importer/osm.js';
import { Point } from '../../../ts/math/primitives/point.js';
import { mulberry32 } from '../../../ts/math/utils.js';
import {
  DEFAULT_RUSH_HOUR,
  RushHourRun,
} from '../../../ts/simulation/flow/rushHourRun.js';
import { drainGenerator } from '../../../ts/world/generation/generationProgress.js';
import { laneGuidesForSegment } from '../../../ts/world/generation/worldGenerator.js';
import { Start } from '../../../ts/world/markings/start.js';
import { applyOsmGen } from '../../../ts/world/osmImport.js';
import { World } from '../../../ts/world/world.js';

const app = {
  applyOsmGen,
  DEFAULT_RUSH_HOUR,
  drainGenerator,
  Graph,
  laneGuidesForSegment,
  mulberry32,
  Osm,
  Point,
  RushHourRun,
  Start,
  World,
};

const node = (id: number, x: number, y: number) => ({
  type: 'node',
  id,
  lon: 34.5 + x / 1000,
  lat: 31.6 + y / 1000,
});

/** A street with four houses that meets a main road out of the town. */
const town = (mainRoad: string) => ({
  elements: [
    node(1, 0, 0),
    node(2, 5, 0),
    node(3, 5, -5),
    node(4, 5, 5),
    { type: 'way', id: 10, nodes: [1, 2], tags: { highway: 'residential' } },
    { type: 'way', id: 11, nodes: [3, 2, 4], tags: { highway: mainRoad } },
    ...[0, 1, 2, 3].flatMap((i) => {
      const id = 100 + i * 10;
      return [
        node(id, i, 0.2),
        node(id + 1, i + 0.4, 0.2),
        node(id + 2, i + 0.4, 0.5),
        node(id + 3, i, 0.5),
        {
          type: 'way',
          id: id + 4,
          nodes: [id, id + 1, id + 2, id + 3, id],
          tags: { building: 'yes' },
        },
      ];
    }),
  ],
});

describe('import-city', () => {
  beforeAll(setupImageMock);

  it('asks for the roads around a city too, but only for its own houses', () => {
    const query = cityQuery('קריית "גת"');
    expect(query).toContain(String.raw`["name:he"="קריית \"גת\""]`);
    expect(query).toMatch(/way\["highway"\].*\(area\.city\);/);
    expect(query).toMatch(/way\["highway"\].*\(around\.line:1500\);/);
    expect(query.match(/way\["building"\].*/g)).toEqual([
      'way["building"](area.city);',
    ]);
    // `out skel;` would drop the tags of lights and signs.
    expect(query.endsWith('out body;')).toBe(true);
  });

  it('builds a town with a start, which everybody can leave', async () => {
    const world = await buildCity<World>(app, town('secondary'));
    expect(world.buildings).toHaveLength(4);
    expect(world.roadBorders.length).toBeGreaterThan(0);
    expect(world.markings.map(({ type }) => type)).toEqual(['start']);

    const report = checkCity(app, world);
    expect(report.refusal).toBeNull();
    expect(report.total).toBeGreaterThan(0);
    expect(report.arrived).toBe(report.total);
  });

  it('refuses a town without a way out', async () => {
    const world = await buildCity<World>(app, town('residential'));
    expect(checkCity(app, world).refusal).toMatch(/no rush hour/);
  });

  it.each([
    ['stands still', { arrived: 5, freed: 0 }, /does not move/],
    ['locks cars in', { arrived: 10, freed: 3 }, /locked in 3 cars/],
  ])('refuses a city that %s', (_, result, refusal) => {
    let time = 0;
    class Run {
      exits = [];
      buildingsLeftOut = 0;
      problem = null;
      isFinished = result.arrived === 10;
      lightColors = () => [];
      advance = (seconds: number) => (time += seconds);
      counts = () => ({ time, total: 10, driving: 5, waiting: 0, ...result });
    }
    const report = checkCity({ ...app, RushHourRun: Run }, null);
    expect(report.refusal).toMatch(refusal);
  });

  it('accepts a long jam that keeps moving', () => {
    let time = 0;
    class Run {
      exits = [];
      buildingsLeftOut = 0;
      problem = null;
      isFinished = false;
      lightColors = () => [];
      advance = (seconds: number) => (time += seconds);
      counts = () => ({
        time,
        total: 1e6,
        arrived: Math.floor(time / 60),
        driving: 5,
        waiting: 0,
        freed: 0,
      });
    }
    const report = checkCity({ ...app, RushHourRun: Run }, null);
    expect(report.refusal).toBeNull();
    expect(report.arrived).toBeLessThan(report.total);
  });
});
