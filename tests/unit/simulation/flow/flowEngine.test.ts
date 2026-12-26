import { describe, expect, it } from 'vitest';
import { readSource } from '../../../../scripts/sources.mjs';
import type { GraphInfo } from '../../../../ts/math/graph/graph.js';
import { Graph } from '../../../../ts/math/graph/graph.js';
import { mulberry32 } from '../../../../ts/math/utils.js';
import type { Trip } from '../../../../ts/simulation/flow/demand.js';
import {
  createDemand,
  DEFAULT_DEMAND,
} from '../../../../ts/simulation/flow/demand.js';
import {
  CAR_LENGTH,
  CarState,
  FlowEngine,
  TICK_SECONDS,
} from '../../../../ts/simulation/flow/flowEngine.js';
import type { RoadNetwork } from '../../../../ts/simulation/flow/roadNetwork.js';
import { compileRoadNetwork } from '../../../../ts/simulation/flow/roadNetwork.js';
import type { RouteTree } from '../../../../ts/simulation/flow/routing.js';
import {
  buildRouteTrees,
  findCityExits,
} from '../../../../ts/simulation/flow/routing.js';
import { Building } from '../../../../ts/world/items/building.js';
import type { BuildingFootprint } from '../../../../ts/world/types.js';
import type { TestRoad } from './flowTestGraph.js';
import { graphOf, linkBetween, metres as at } from './flowTestGraph.js';

function townOf(...roads: TestRoad[]): {
  network: RoadNetwork;
  trees: RouteTree[];
} {
  const network = compileRoadNetwork(graphOf(...roads));
  return { network, trees: buildRouteTrees(network, findCityExits(network)) };
}

/** Breaks when a car's front is past the rear of the car ahead of it. */
function expectNoOverlap(engine: FlowEngine, network: RoadNetwork): void {
  for (const { id, lanes } of network.links) {
    for (let lane = 0; lane < lanes; lane++) {
      const cars = engine.carsOn(id, lane);
      for (let i = 1; i < cars.length; i++) {
        const gap =
          engine.position[cars[i - 1]] - CAR_LENGTH - engine.position[cars[i]];
        if (gap < -1e-9) {
          throw new Error(`cars ${cars[i - 1]}, ${cars[i]} overlap by ${-gap}`);
        }
      }
    }
  }
}

/** Every car is in exactly one place, and none is lost or made up. */
function expectAllCarsAccountedFor(
  engine: FlowEngine,
  network: RoadNetwork,
): void {
  const onRoads = network.links.flatMap(({ id }) => engine.carsOn(id));
  const [pending, waiting, driving, arrived] = engine.countStates();
  expect(new Set(onRoads).size).toBe(onRoads.length);
  expect(onRoads.every((car) => engine.state[car] === CarState.Driving)).toBe(
    true,
  );
  expect(driving).toBe(onRoads.length);
  const departed = engine.enteredAt.filter((time) => !Number.isNaN(time));
  expect(departed.length).toBe(arrived + driving);
  expect(pending + waiting + departed.length).toBe(engine.trips.length);
}

function runUntilEmpty(
  engine: FlowEngine,
  maxSeconds: number,
  onStep?: () => void,
): void {
  const end = engine.time + maxSeconds;
  while (engine.countStates()[CarState.Arrived] < engine.trips.length) {
    if (engine.time > end) {
      throw new Error(`still ${engine.countStates()} after ${maxSeconds} s`);
    }
    engine.step();
    onStep?.();
  }
}

const EXIT_ROAD = { highwayType: 'primary', maxSpeed: 50, oneWay: true };

describe('FlowEngine: one road', () => {
  const { network, trees } = townOf({
    through: [at(0, 0), at(1000, 0)],
    ...EXIT_ROAD,
  });
  const trip = (position: number, departAt = 0): Trip => ({
    departAt,
    link: 0,
    position,
    route: 0,
  });

  it('drives a lone car out in about the free-flow time', () => {
    const engine = new FlowEngine(network, trees, [trip(0)]);
    runUntilEmpty(engine, 200);
    const seconds = engine.arrivedAt[0] - engine.enteredAt[0];
    // 72 s at a constant 50 km/h, plus the pull-away.
    expect(seconds).toBeGreaterThan(72);
    expect(seconds).toBeLessThan(85);
  });

  it('starts no car before its time', () => {
    const engine = new FlowEngine(network, trees, [trip(0, 1030)], 1000);
    engine.advance(29);
    expect(engine.countStates()).toEqual([1, 0, 0, 0]);
    engine.advance(2);
    expect(engine.state[0]).toBe(CarState.Driving);
  });

  it('a standing queue drains at a real lane capacity', () => {
    // 140 cars bumper to bumper, waiting for the road ahead to open.
    const queue = Array.from({ length: 140 }, (_, i) => trip(10 + i * 7));
    const engine = new FlowEngine(network, trees, queue);
    engine.step();
    expect(engine.countStates()[CarState.Driving]).toBe(140);
    runUntilEmpty(engine, 1000, () => expectNoOverlap(engine, network));

    const times = [...engine.arrivedAt].sort((a, b) => a - b).slice(20);
    const perHour =
      ((times.length - 1) * 3600) / (times[times.length - 1] - times[0]);
    expect(perHour).toBeGreaterThan(1500);
    expect(perHour).toBeLessThan(2200);
  });

  it('keeps a car at home while the street in front of it is full', () => {
    const passing = Array.from({ length: 60 }, (_, i) => trip(5 + i * 7));
    const engine = new FlowEngine(network, trees, [
      ...passing,
      trip(424, TICK_SECONDS * 2),
    ]);
    engine.advance(2);
    expect(engine.state[60]).toBe(CarState.Waiting);
    expectAllCarsAccountedFor(engine, network);
    runUntilEmpty(engine, 1000, () => expectNoOverlap(engine, network));
    expect(engine.enteredAt[60]).toBeGreaterThan(5);
  });

  it('lets a car out only where the next one can still brake', () => {
    const engine = new FlowEngine(network, trees, [
      trip(0),
      trip(530, 40), // the first car is right in front of the house
    ]);
    let hardest = 0;
    let before = 0;
    runUntilEmpty(engine, 300, () => {
      hardest = Math.max(hardest, before - engine.speed[0]);
      before = engine.state[0] === CarState.Arrived ? 0 : engine.speed[0];
    });
    expect(hardest / TICK_SECONDS).toBeLessThan(5);
  });
});

describe('FlowEngine: across links', () => {
  it('slows down before a slower road, not on it', () => {
    const { network, trees } = townOf(
      { through: [at(0, 0), at(500, 0)], maxSpeed: 90, oneWay: true },
      { through: [at(500, 0), at(800, 0)], ...EXIT_ROAD, maxSpeed: 30 },
    );
    const start = linkBetween(network, at(0, 0), at(500, 0)).id;
    const engine = new FlowEngine(network, trees, [
      { departAt: 0, link: start, position: 0, route: 0 },
    ]);
    let top = 0;
    while (engine.link[0] === start) {
      top = Math.max(top, engine.speed[0]);
      engine.step();
    }
    expect(top * 3.6).toBeGreaterThan(80);
    expect(engine.speed[0] * 3.6).toBeLessThan(35);
  });

  it('a queue reaches back into the roads before it', () => {
    // A slow end holds everybody up; the cars started two links earlier.
    const { network, trees } = townOf(
      { through: [at(0, 0), at(300, 0)], maxSpeed: 50, oneWay: true },
      { through: [at(300, 0), at(330, 0)], maxSpeed: 40, oneWay: true },
      { through: [at(330, 0), at(400, 0)], ...EXIT_ROAD, maxSpeed: 5 },
    );
    const start = linkBetween(network, at(0, 0), at(300, 0)).id;
    const trips = Array.from({ length: 40 }, (_, i) => ({
      departAt: 0,
      link: start,
      position: 5 + i * 7,
      route: 0,
    }));
    const engine = new FlowEngine(network, trees, trips);
    engine.advance(90);
    const held = engine.carsOn(start);
    expect(held.length).toBeGreaterThan(5);
    for (const car of held) expect(engine.speed[car] * 3.6).toBeLessThan(10);
    runUntilEmpty(engine, 2000, () => expectNoOverlap(engine, network));
  });

  it('two full roads merge into one: nobody overlaps, both sides move', () => {
    const { network, trees } = townOf(
      { through: [at(0, 0), at(300, 100)], maxSpeed: 50, oneWay: true },
      { through: [at(0, 200), at(300, 100)], maxSpeed: 50, oneWay: true },
      { through: [at(300, 100), at(600, 100)], ...EXIT_ROAD },
    );
    const sides = [at(0, 0), at(0, 200)].map(
      (from) => linkBetween(network, from, at(300, 100)).id,
    );
    const trips = Array.from({ length: 80 }, (_, i) => ({
      departAt: 0,
      link: sides[i % 2],
      position: 5 + Math.floor(i / 2) * 7,
      route: 0,
    }));
    const engine = new FlowEngine(network, trees, trips);
    let halfway: number[] | undefined;
    runUntilEmpty(engine, 1000, () => {
      expectNoOverlap(engine, network);
      if (!halfway && engine.countStates()[CarState.Arrived] === 40) {
        halfway = sides.map((link) => engine.carsOn(link).length);
      }
    });
    expect(Math.abs(halfway![0] - halfway![1])).toBeLessThanOrEqual(4);
  });

  it('a car does not drive into the rear of one that is still turning off', () => {
    // The first car crawls into a very slow side road; the second goes on.
    const { network, trees } = townOf(
      { through: [at(0, 0), at(200, 0)], maxSpeed: 50, oneWay: true },
      { through: [at(200, 0), at(200, 50)], ...EXIT_ROAD, maxSpeed: 3 },
      { through: [at(200, 0), at(600, 0)], ...EXIT_ROAD },
    );
    const start = linkBetween(network, at(0, 0), at(200, 0)).id;
    const slow = linkBetween(network, at(200, 0), at(200, 50)).id;
    const slowRoute = trees.findIndex((tree) => tree.exit.link === slow);
    const engine = new FlowEngine(network, trees, [
      { departAt: 0, link: start, position: 190, route: slowRoute },
      { departAt: 0, link: start, position: 180, route: 1 - slowRoute },
    ]);
    runUntilEmpty(engine, 1000, () => {
      if (engine.link[0] !== slow || engine.link[1] !== start) return;
      const rear = 200 + engine.position[0] - CAR_LENGTH;
      expect(engine.position[1]).toBeLessThanOrEqual(rear + 1e-9);
    });
    expect(engine.arrivedAt[1]).toBeLessThan(engine.arrivedAt[0]);
  });
});

describe('FlowEngine: at a junction', () => {
  it('a house at the end of a street waits until the car ahead is gone', () => {
    const { network, trees } = townOf(
      { through: [at(0, 0), at(100, 0)], maxSpeed: 50, oneWay: true },
      { through: [at(100, 0), at(400, 0)], ...EXIT_ROAD },
    );
    const start = linkBetween(network, at(0, 0), at(100, 0)).id;
    const engine = new FlowEngine(network, trees, [
      { departAt: 0, link: start, position: 99, route: 0 },
      { departAt: 0, link: start, position: 100, route: 0 },
    ]);
    while (engine.state[1] !== CarState.Driving) engine.step();
    // The first car turned off with its rear still in the street.
    expect(engine.link[0]).not.toBe(start);
    expect(engine.position[0]).toBeGreaterThan(CAR_LENGTH);
    runUntilEmpty(engine, 300, () => expectNoOverlap(engine, network));
  });

  it('two cars that reach a merge side by side enter one by one', () => {
    // Very short approaches: no time to line up before the junction.
    const { network, trees } = townOf(
      { through: [at(0, 0), at(200, 0)], maxSpeed: 90, oneWay: true },
      { through: [at(192, 6), at(200, 0)], maxSpeed: 90, oneWay: true },
      { through: [at(200, 0), at(500, 0)], ...EXIT_ROAD, maxSpeed: 90 },
    );
    const long = linkBetween(network, at(0, 0), at(200, 0)).id;
    const short = linkBetween(network, at(192, 6), at(200, 0)).id;
    // One arrives at speed while the other pulls out, at every offset.
    for (let departAt = 8; departAt < 16; departAt += TICK_SECONDS) {
      const engine = new FlowEngine(network, trees, [
        { departAt: 0, link: long, position: 0, route: 0 },
        { departAt, link: short, position: 9, route: 0 },
      ]);
      runUntilEmpty(engine, 300, () => expectNoOverlap(engine, network));
    }
  });
});

describe('FlowEngine: the bundled city', () => {
  const world = JSON.parse(readSource('store/world/Ashkelon_city.world')) as {
    graph: GraphInfo;
    decoration: { buildings: BuildingFootprint[] };
  };
  const network = compileRoadNetwork(Graph.load(world.graph));
  const trees = buildRouteTrees(network, findCityExits(network));
  const buildings = world.decoration.buildings.map((footprint) =>
    Building.loadFootprint(footprint),
  );
  const startEngine = (): FlowEngine => {
    const { trips } = createDemand(
      network,
      trees,
      buildings,
      DEFAULT_DEMAND,
      mulberry32(7),
    );
    return new FlowEngine(network, trees, trips, DEFAULT_DEMAND.windowStart);
  };

  it('is the same at ×1 and ×60, with every car accounted for', () => {
    const slow = startEngine();
    const fast = startEngine();
    const minutes = 25;
    // 60 frames per second: 1/60 s of model time per frame, or a whole second.
    for (let frame = 0; frame < minutes * 60 * 60; frame++) {
      slow.advance(1 / 60);
    }
    for (let frame = 0; frame < minutes * 60; frame++) {
      fast.advance(1);
      if (frame % 5 === 0) expectNoOverlap(fast, network);
    }
    expect(fast.time).toBeCloseTo(8 * 3600 + minutes * 60);
    expect(slow.time).toBe(fast.time);
    expect(slow.state).toEqual(fast.state);
    expect(slow.link).toEqual(fast.link);
    expect(slow.position).toEqual(fast.position);

    expect(fast.trips.length).toBeGreaterThan(9000);
    expect(fast.countStates()[CarState.Driving]).toBeGreaterThan(1000);
    expect(fast.countStates()[CarState.Arrived]).toBeGreaterThan(1000);
    expectAllCarsAccountedFor(fast, network);
    // Half a minute on an idle core, over one on a busy one: only for a hang.
  }, 240_000);
});
