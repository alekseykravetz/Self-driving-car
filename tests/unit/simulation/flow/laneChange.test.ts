/**
 * Cars that change lanes: where a road gets narrower, before a turn, around a
 * queue, and what a change looks like on the map.
 */
import { describe, expect, it } from 'vitest';
import type { VisibleWorldRect } from '../../../../ts/math/primitives/rect.js';
import { CarPlacement } from '../../../../ts/simulation/flow/carPlacement.js';
import type { Trip } from '../../../../ts/simulation/flow/demand.js';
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
import { compileTrafficControl } from '../../../../ts/simulation/flow/trafficControl.js';
import type { TestRoad, Vertex } from './flowTestGraph.js';
import { graphOf, linkBetween, metres as at } from './flowTestGraph.js';

const road = (
  from: Vertex,
  to: Vertex,
  lanes: number,
  metadata: Partial<TestRoad> = {},
): TestRoad => ({
  through: [from, to],
  highwayType: 'residential',
  maxSpeed: 50,
  oneWay: true,
  lanes,
  ...metadata,
});
const EXIT = { highwayType: 'primary' };

const EVERYWHERE: VisibleWorldRect = {
  minX: -1e6,
  minY: -1e6,
  maxX: 1e6,
  maxY: 1e6,
};

class Roads {
  readonly network: RoadNetwork;
  readonly #trees: RouteTree[];

  constructor(...roads: TestRoad[]) {
    this.network = compileRoadNetwork(graphOf(...roads));
    this.#trees = buildRouteTrees(this.network, findCityExits(this.network));
  }

  link(from: Vertex, to: Vertex): number {
    return linkBetween(this.network, from, to).id;
  }

  trip(link: number, exit: number, position: number, departAt = 0): Trip {
    const route = this.#trees.findIndex((tree) => tree.exit.link === exit);
    return { departAt, link, position, route };
  }

  start(trips: Trip[]): FlowEngine {
    return new FlowEngine(
      this.network,
      this.#trees,
      [...trips].sort((a, b) => a.departAt - b.departAt),
      0,
      compileTrafficControl(this.network),
    );
  }

  /** Lane 0 is the leftmost one of its link. */
  laneOf(engine: FlowEngine, car: number): number {
    const link = engine.link[car];
    const { lanes } = this.network.links[link];
    return Array.from({ length: lanes }, (_, lane) => lane).findIndex((lane) =>
      engine.carsOn(link, lane).includes(car),
    );
  }

  expectNoOverlap(engine: FlowEngine): void {
    for (const { id, lanes } of this.network.links) {
      for (let lane = 0; lane < lanes; lane++) {
        const cars = engine.carsOn(id, lane);
        for (let i = 1; i < cars.length; i++) {
          const rear = engine.position[cars[i - 1]] - CAR_LENGTH;
          // Not an `expect` each: this runs for every car in every step.
          if (engine.position[cars[i]] > rear + 1e-9) {
            throw new Error(`cars ${cars[i - 1]}, ${cars[i]} overlap`);
          }
        }
      }
    }
  }

  runUntilEmpty(
    engine: FlowEngine,
    maxSeconds: number,
    onStep?: () => void,
  ): void {
    while (engine.countStates()[CarState.Arrived] < engine.trips.length) {
      if (engine.time > maxSeconds) {
        throw new Error(`still ${engine.countStates()} after ${maxSeconds} s`);
      }
      engine.step();
      this.expectNoOverlap(engine);
      onStep?.();
    }
  }
}

/** Px between the middles of the two cars that are nearest to each other. */
function nearestPair(engine: FlowEngine, placement: CarPlacement): number {
  const cars = placement.carsIn(engine, EVERYWHERE);
  let nearest = Infinity;
  cars.forEach((a, i) => {
    for (const b of cars.slice(i + 1)) {
      nearest = Math.min(nearest, Math.hypot(a.x - b.x, a.y - b.y));
    }
  });
  return nearest;
}

describe('two lanes that become one', () => {
  const [START, NARROW, END] = [at(0, 0), at(600, 0), at(1200, 0)];
  const roads = new Roads(road(START, NARROW, 2), road(NARROW, END, 1, EXIT));
  const wide = roads.link(START, NARROW);
  const narrow = roads.link(NARROW, END);
  /** More cars than one lane can take: 2 every 2.4 s, in both lanes. */
  const busy = (): FlowEngine =>
    roads.start(
      Array.from({ length: 200 }, (_, i) =>
        roads.trip(wide, narrow, 5 + (i % 4) * 60, Math.floor(i / 4) * 4.8),
      ),
    );
  const meanSpeed = (engine: FlowEngine, link: number): number => {
    const cars = engine.carsOn(link);
    return cars.reduce((sum, car) => sum + engine.speed[car], 0) / cars.length;
  };

  it('the queue stands before the narrow place, not behind it', () => {
    const engine = busy();
    engine.advance(200);
    expect(engine.carsOn(wide).length).toBeGreaterThan(40);
    expect(meanSpeed(engine, wide) * 3.6).toBeLessThan(20);
    expect(meanSpeed(engine, narrow) * 3.6).toBeGreaterThan(35);
  });

  it('everybody gets through, at the rate of a full lane', () => {
    const engine = busy();
    roads.runUntilEmpty(engine, 1200);
    const times = [...engine.arrivedAt].sort((a, b) => a - b).slice(60, 180);
    const perHour = (119 * 3600) / (times[119] - times[0]);
    expect(perHour).toBeGreaterThan(1200);
    expect(engine.freedCars).toBe(0);
  });

  it('both lanes move: they take turns', () => {
    const engine = busy();
    engine.advance(150);
    const left = engine.carsOn(wide, 0);
    const right = engine.carsOn(wide, 1);
    expect(left.length).toBeGreaterThan(5);
    expect(right.length).toBeGreaterThan(5);
    engine.advance(90);
    const gone = (cars: number[]): number =>
      cars.filter((car) => engine.link[car] !== wide).length;
    expect(gone(left)).toBeGreaterThan(4);
    expect(gone(right)).toBeGreaterThan(4);
  });
});

describe('before a turn', () => {
  const [START, NODE] = [at(0, 0), at(400, 0)];
  const [LEFT, AHEAD, RIGHT] = [at(400, -400), at(800, 0), at(400, 400)];
  const roads = new Roads(
    road(START, NODE, 3),
    road(NODE, LEFT, 1, EXIT),
    road(NODE, AHEAD, 3, EXIT),
    road(NODE, RIGHT, 1, EXIT),
  );
  const start = roads.link(START, NODE);
  const exits = [LEFT, AHEAD, RIGHT].map((to) => roads.link(NODE, to));

  it('every car is in the lane of its turn in time', () => {
    // Slow enough for everybody to find a gap.
    const engine = roads.start(
      Array.from({ length: 45 }, (_, i) =>
        roads.trip(start, exits[i % 3], 5, i * 5),
      ),
    );
    const lastLane = new Map<number, number>();
    roads.runUntilEmpty(engine, 600, () => {
      for (const car of engine.carsOn(start)) {
        lastLane.set(car, roads.laneOf(engine, car));
      }
    });
    engine.trips.forEach((_, car) => {
      if (car % 3 === 0) expect(lastLane.get(car)).toBe(0);
      if (car % 3 === 2) expect(lastLane.get(car)).toBe(2);
    });
    expect(engine.lateTurns).toBe(0);
  });

  it('nobody is stuck in a wrong lane, even in a dense crowd', () => {
    const trips = Array.from({ length: 160 }, (_, i) =>
      roads.trip(start, exits[(i * 7) % 3], 5 + (i % 50) * 7, 0),
    );
    const engine = roads.start(trips);
    const standing = new Float64Array(trips.length);
    let longest = 0;
    roads.runUntilEmpty(engine, 900, () => {
      trips.forEach((_, car) => {
        const stands =
          engine.state[car] === CarState.Driving && engine.speed[car] < 0.1;
        standing[car] = stands ? standing[car] + TICK_SECONDS : 0;
        longest = Math.max(longest, standing[car]);
      });
    });
    expect(longest).toBeLessThan(60);
    expect(engine.freedCars).toBe(0);
  });

  it('who turns from a wrong lane drives through nobody', () => {
    const trips = Array.from({ length: 120 }, (_, i) =>
      roads.trip(start, exits[(i * 7) % 3], 45 + (i % 50) * 7, 0),
    );
    const engine = roads.start(trips);
    const placement = new CarPlacement(roads.network);
    let nearest = Infinity;
    let hardest = 0;
    const before = new Float64Array(trips.length);
    roads.runUntilEmpty(engine, 900, () => {
      trips.forEach((_, car) => {
        if (engine.state[car] !== CarState.Driving) return;
        hardest = Math.max(hardest, before[car] - engine.speed[car]);
        before[car] = engine.speed[car];
      });
      nearest = Math.min(nearest, nearestPair(engine, placement));
    });
    expect(engine.lateTurns).toBeGreaterThan(0);
    // Middle to middle; a car is 25 px wide and 63 px long.
    expect(nearest).toBeGreaterThan(25);
    expect(hardest / TICK_SECONDS).toBeLessThan(8.5);
  });

  it('a house right before the turn is no trap', () => {
    // It has to go to the left lane, 12 m before the junction.
    const engine = roads.start([roads.trip(start, exits[0], 388)]);
    roads.runUntilEmpty(engine, 120);
  });
});

describe('leaving a ring of two lanes', () => {
  it('from the inner lane, without driving through the outer one', () => {
    const [START, ENTRY, FORK] = [at(0, 0), at(400, 0), at(440, 0)];
    const ring = { roundabout: true, maxSpeed: 30 };
    const [on, off] = [at(480, 0), at(440, 300)];
    const roads = new Roads(
      road(START, ENTRY, 2),
      road(ENTRY, FORK, 2, ring),
      road(FORK, on, 2, ring),
      road(on, at(800, 0), 2, EXIT),
      road(FORK, off, 1, EXIT),
    );
    const start = roads.link(START, ENTRY);
    const exits = [roads.link(on, at(800, 0)), roads.link(FORK, off)];
    const ringLink = roads.link(ENTRY, FORK);
    const engine = roads.start(
      Array.from({ length: 100 }, (_, i) =>
        roads.trip(start, exits[i % 2], 5 + (i % 50) * 7),
      ),
    );
    const placement = new CarPlacement(roads.network);
    const leftInside = new Set<number>();
    let nearest = Infinity;
    roads.runUntilEmpty(engine, 900, () => {
      for (const car of engine.carsOn(ringLink, 0)) {
        if (car % 2 === 1) leftInside.add(car);
      }
      nearest = Math.min(nearest, nearestPair(engine, placement));
    });
    expect(leftInside.size).toBeGreaterThan(3);
    expect(nearest).toBeGreaterThan(25);
    expect(engine.freedCars).toBe(0);
  });
});

describe('overtaking', () => {
  const [START, NODE] = [at(0, 0), at(1000, 0)];
  const side = at(1000, 60);
  const roads = new Roads(
    road(START, NODE, 2),
    road(NODE, at(1600, 0), 2, EXIT),
    // A side road where cars crawl: its queue reaches back to the junction.
    road(NODE, side, 1, { ...EXIT, maxSpeed: 4 }),
  );
  const start = roads.link(START, NODE);
  const ahead = roads.link(NODE, at(1600, 0));
  const slow = roads.link(NODE, side);

  it('passes a queue that waits to turn off', () => {
    const queue = Array.from({ length: 25 }, (_, i) =>
      roads.trip(start, slow, 995 - i * 7),
    );
    const last = roads.trip(start, ahead, 10, 1);
    const engine = roads.start([...queue, last]);
    const car = engine.trips.indexOf(last);
    while (engine.state[car] !== CarState.Arrived) {
      if (engine.time > 400) throw new Error('it waits behind the queue');
      engine.step();
      roads.expectNoOverlap(engine);
    }
    // 1590 m at 50 km/h are 115 s; the queue needs far longer.
    expect(engine.time).toBeLessThan(150);
    expect(engine.countStates()[CarState.Arrived]).toBeLessThan(15);
  });

  it('two lanes carry more than one', () => {
    const lastOut = (lanes: number): number => {
      const place = new Roads(road(START, at(1500, 0), lanes, EXIT));
      const trips = Array.from({ length: 200 }, (_, i) =>
        place.trip(0, 0, 5 + (i % 10) * 25),
      );
      const engine = place.start(trips);
      place.runUntilEmpty(engine, 2000);
      return engine.time;
    };
    expect(lastOut(1) / lastOut(2)).toBeGreaterThan(1.25);
  });
});

describe('a change of lanes on the map', () => {
  it('is a smooth drive to the side, without a jump or a spin', () => {
    // One car has to go from the right lane to the left one.
    const [START, NODE] = [at(0, 0), at(300, 0)];
    const roads = new Roads(
      road(START, NODE, 2),
      road(NODE, at(300, -300), 1, EXIT),
      road(NODE, at(600, 0), 2, EXIT),
    );
    const exit = roads.link(NODE, at(300, -300));
    const engine = roads.start([roads.trip(roads.link(START, NODE), exit, 5)]);
    const placement = new CarPlacement(roads.network);
    engine.step();
    const sides: number[] = [];
    let before = placement.carsIn(engine, EVERYWHERE)[0];
    while (engine.position[0] < 280) {
      engine.advance(0.02);
      const [car] = placement.carsIn(engine, EVERYWHERE);
      expect(Math.hypot(car.x - before.x, car.y - before.y)).toBeLessThan(6);
      expect(Math.abs(car.angle - before.angle)).toBeLessThan(0.05);
      // Never more than some 25 degrees off the direction of the road.
      expect(Math.abs(Math.cos(car.angle))).toBeLessThan(0.42);
      sides.push(car.y);
      before = car;
    }
    expect(sides[0]).toBeCloseTo(25);
    expect(sides[sides.length - 1]).toBeCloseTo(-25);
    for (let i = 1; i < sides.length; i++) {
      expect(sides[i]).toBeLessThanOrEqual(sides[i - 1] + 1e-6);
    }
  });
});
