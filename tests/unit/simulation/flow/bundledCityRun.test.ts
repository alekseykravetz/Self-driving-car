/**
 * The whole morning of the bundled city, with its real lights and signs. A
 * rule that locks cars in shows up here first: with thousands of cars on
 * thousands of junctions every odd case happens.
 */
import { expect, it } from 'vitest';
import { readSource } from '../../../../scripts/sources.mjs';
import type { GraphInfo } from '../../../../ts/math/graph/graph.js';
import { Graph } from '../../../../ts/math/graph/graph.js';
import { mulberry32 } from '../../../../ts/math/utils.js';
import {
  DEFAULT_RUSH_HOUR,
  RushHourRun,
} from '../../../../ts/simulation/flow/rushHourRun.js';
import type { RoadSign } from '../../../../ts/simulation/flow/trafficControl.js';
import { Building } from '../../../../ts/world/items/building.js';
import type { BuildingFootprint } from '../../../../ts/world/types.js';

it('everybody gets out, and the rules lock nobody in', () => {
  const world = JSON.parse(readSource('store/world/Ashkelon_city.world')) as {
    graph: GraphInfo;
    decoration: { buildings: BuildingFootprint[] };
    markings: (RoadSign & { type: string })[];
  };
  const run = new RushHourRun(
    {
      graph: Graph.load(world.graph),
      buildings: world.decoration.buildings.map((footprint) =>
        Building.loadFootprint(footprint),
      ),
      markings: world.markings,
    },
    DEFAULT_RUSH_HOUR,
    () => mulberry32(1),
  );
  expect(run.lightColors().length).toBe(111);
  expect(run.lightColors().filter((color) => color === 'off').length).toBe(5);

  let most = 0;
  while (!run.isFinished && run.counts().time < 11.5 * 3600) {
    run.advance(60);
    most = Math.max(most, run.counts().driving);
  }
  const { arrived, total, freed } = run.counts();
  expect(total).toBeGreaterThan(9000);
  expect(arrived).toBe(total);
  expect(most).toBeGreaterThan(3000);
  // One or two are chance; many are an error in the rules, not a jam.
  expect(freed).toBeLessThanOrEqual(2);
  // Half a minute on an idle core, two on a busy one: only for a hang.
}, 360_000);
