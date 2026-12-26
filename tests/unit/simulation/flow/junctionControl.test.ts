/**
 * The junction rules at work: what cars do at a light, at a ring, on a minor
 * road, on a left turn, and in front of a full road.
 */
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../../../ts/math/utils.js';
import type { Trip } from '../../../../ts/simulation/flow/demand.js';
import {
  CAR_LENGTH,
  CarState,
  FlowEngine,
} from '../../../../ts/simulation/flow/flowEngine.js';
import type { RoadNetwork } from '../../../../ts/world/traffic/roadNetwork.js';
import { compileRoadNetwork } from '../../../../ts/world/traffic/roadNetwork.js';
import type { RouteTree } from '../../../../ts/simulation/flow/routing.js';
import {
  buildRouteTrees,
  findCityExits,
} from '../../../../ts/simulation/flow/routing.js';
import type { RoadSigns } from '../../../../ts/simulation/flow/trafficControl.js';
import { compileTrafficControl } from '../../../../ts/simulation/flow/trafficControl.js';
import type { TestRoad, Vertex } from './flowTestGraph.js';
import { graphOf, linkBetween, metres as at } from './flowTestGraph.js';

const CENTRE = at(0, 0);
const [WEST, EAST] = [at(-300, 0), at(300, 0)];
const [NORTH, SOUTH] = [at(0, -300), at(0, 300)];

class Town {
  readonly network: RoadNetwork;
  readonly #trees: RouteTree[];
  readonly #signs: RoadSigns | undefined;

  constructor(roads: TestRoad[], signs?: RoadSigns) {
    this.network = compileRoadNetwork(graphOf(...roads));
    this.#trees = buildRouteTrees(this.network, findCityExits(this.network));
    this.#signs = signs;
  }

  link(from: Vertex, to: Vertex): number {
    return linkBetween(this.network, from, to).id;
  }

  /** `count` cars one behind the other, the first one `position` m along. */
  queue(
    from: Vertex,
    to: Vertex,
    exit: Vertex,
    count: number,
    { position = 5 + count * 7, departAt = 0 } = {},
  ): Trip[] {
    const route = this.#trees.findIndex(({ exit: { link } }) => {
      const { point } = this.network.nodes[this.network.links[link].to];
      return point.x === exit[0] && point.y === exit[1];
    });
    if (route < 0) throw new Error(`no exit at ${exit}`);
    const link = this.link(from, to);
    return Array.from({ length: count }, (_, i) => ({
      departAt,
      link,
      position: position - i * 7,
      route,
    }));
  }

  start(trips: Trip[]): FlowEngine {
    const inOrder = [...trips].sort((a, b) => a.departAt - b.departAt);
    return new FlowEngine(
      this.network,
      this.#trees,
      inOrder,
      0,
      compileTrafficControl(this.network, this.#signs),
    );
  }
}

function runUntilEmpty(
  engine: FlowEngine,
  maxSeconds: number,
  onStep?: () => void,
): void {
  while (engine.countStates()[CarState.Arrived] < engine.trips.length) {
    if (engine.time > maxSeconds) {
      throw new Error(`still ${engine.countStates()} after ${maxSeconds} s`);
    }
    engine.step();
    onStep?.();
  }
}

/** One-way roads that meet at the centre; the last ones lead out. */
const into = (from: Vertex, metadata: Partial<TestRoad> = {}): TestRoad => ({
  through: [from, CENTRE],
  highwayType: 'residential',
  maxSpeed: 50,
  oneWay: true,
  ...metadata,
});
const outTo = (to: Vertex, metadata: Partial<TestRoad> = {}): TestRoad => ({
  through: [CENTRE, to],
  highwayType: 'primary',
  maxSpeed: 50,
  oneWay: true,
  ...metadata,
});

const lightFor = (
  from: Vertex,
): {
  center: { x: number; y: number };
  directionVector: { x: number; y: number };
} => {
  const length = Math.hypot(...from);
  const directionVector = { x: -from[0] / length, y: -from[1] / length };
  return {
    center: { x: -directionVector.x * 84, y: -directionVector.y * 84 },
    directionVector,
  };
};

describe('a traffic light', () => {
  const lights = [lightFor(WEST), lightFor(NORTH)];
  const town = new Town([into(WEST), into(NORTH), outTo(EAST), outTo(SOUTH)], {
    lights,
    givesWay: [],
  });
  const approaches = [town.link(WEST, CENTRE), town.link(NORTH, CENTRE)];

  it('nobody passes on red, and both sides get through', () => {
    const engine = town.start([
      ...town.queue(WEST, CENTRE, EAST, 25),
      ...town.queue(NORTH, CENTRE, SOUTH, 25),
    ]);
    const LINE = 294;
    const before = new Float64Array(engine.trips.length);
    let stoodAtRed = 0;
    runUntilEmpty(engine, 600, () => {
      approaches.forEach((link, index) => {
        const isRed = engine.colorOfLight(index) === 'red';
        engine.trips.forEach((trip, car) => {
          if (trip.link !== link || !isRed) return;
          const hasPassed =
            engine.link[car] !== link || engine.position[car] > LINE + 1e-6;
          // Compared with the last step: a car behind the line may drive on.
          if (before[car] > 0 && before[car] <= LINE) {
            expect(hasPassed).toBe(false);
            if (engine.speed[car] === 0) stoodAtRed++;
          }
        });
      });
      engine.trips.forEach((trip, car) => {
        before[car] =
          engine.link[car] === trip.link ? engine.position[car] : Infinity;
      });
    });
    expect(stoodAtRed).toBeGreaterThan(100);
    expect(engine.freedCars).toBe(0);
  });

  it('also one that stands alone holds the traffic up', () => {
    const alone = new Town([into(WEST), outTo(EAST)], {
      lights: [],
      givesWay: [],
    });
    const lit = new Town([into(WEST), into(NORTH), outTo(EAST), outTo(SOUTH)], {
      lights: [lightFor(WEST)],
      givesWay: [],
    });
    const lastOut = (place: Town): number => {
      const engine = place.start(place.queue(WEST, CENTRE, EAST, 35));
      runUntilEmpty(engine, 600);
      return engine.time;
    };
    expect(lastOut(lit)).toBeGreaterThan(lastOut(alone) + 10);
  });
});

/**
 * A left or right turn with a second light 5 m behind the first junction, in
 * the phase of the crossing road: no car fits between the two.
 */
describe('a second light in the middle of a junction', () => {
  const BEHIND = at(0, 15);
  const FAR_EAST = at(300, 15);
  const roads = [
    into(WEST),
    into(NORTH),
    into(EAST),
    { ...into(WEST), through: [CENTRE, BEHIND] },
    { ...outTo(EAST), through: [BEHIND, FAR_EAST] },
    { ...outTo(SOUTH), through: [BEHIND, SOUTH] },
    // Its cars cross the turn, so nobody may stop in the junction.
    outTo(at(-300, 60)),
  ];
  const [x, y] = at(0, 5);
  const inner = { center: { x, y }, directionVector: { x: 0, y: 1 } };

  it.each([
    ['who came in on green clears the junction', WEST],
    ['who came in without a light gets a green there', EAST],
  ])('%s', (_, lit) => {
    const town = new Town(roads, {
      lights: [lightFor(lit), inner],
      givesWay: [],
    });
    const engine = town.start(town.queue(WEST, CENTRE, FAR_EAST, 12));
    runUntilEmpty(engine, 300);
    expect(engine.freedCars).toBe(0);
  });
});

/** Runs a town with and without the others; how much later is one car? */
function delayOf(town: Town, trip: Trip, others: Trip[]): number {
  const arrival = (trips: Trip[]): number => {
    const engine = town.start(trips);
    runUntilEmpty(engine, 900);
    expect(engine.freedCars).toBe(0);
    return engine.arrivedAt[engine.trips.indexOf(trip)];
  };
  return arrival([trip, ...others]) - arrival([trip]);
}

describe('giving way', () => {
  /** One car per 3.6 s: no gap between them is long enough to cross. */
  const stream = (
    town: Town,
    from: Vertex,
    exit: Vertex,
    seconds = 60,
  ): Trip[] =>
    Array.from({ length: Math.floor(seconds / 3.6) }, (_, i) =>
      town.queue(from, CENTRE, exit, 1, { position: 5, departAt: i * 3.6 }),
    ).flat();

  it('a side street waits for the main road, which does not slow down', () => {
    const town = new Town([
      into(WEST, { highwayType: 'secondary' }),
      into(NORTH),
      outTo(EAST),
      outTo(SOUTH),
    ]);
    const main = stream(town, WEST, EAST);
    const [side] = town.queue(NORTH, CENTRE, SOUTH, 1, { departAt: 5 });
    expect(delayOf(town, side, main)).toBeGreaterThan(8);
    expect(
      delayOf(town, main[4], [side, ...main.filter((t) => t !== main[4])]),
    ).toBeLessThan(2.5);
  });

  it('a sign turns that around', () => {
    const roads = [
      into(WEST, { highwayType: 'secondary' }),
      into(NORTH),
      outTo(EAST),
      outTo(SOUTH),
    ];
    const town = new Town(roads, { lights: [], givesWay: [lightFor(WEST)] });
    const [side] = town.queue(NORTH, CENTRE, SOUTH, 1, { departAt: 5 });
    expect(delayOf(town, side, stream(town, WEST, EAST))).toBeLessThan(1);
  });

  it('a left turn waits for the oncoming cars', () => {
    const twoWay = (end: Vertex): TestRoad => ({
      through: [CENTRE, end],
      highwayType: 'primary',
      maxSpeed: 50,
    });
    const town = new Town([WEST, EAST, NORTH].map(twoWay));
    const [left] = town.queue(WEST, CENTRE, NORTH, 1, { departAt: 5 });
    const [straight] = town.queue(WEST, CENTRE, EAST, 1, { departAt: 5 });
    const oncoming = stream(town, EAST, WEST);
    expect(delayOf(town, left, oncoming)).toBeGreaterThan(8);
    expect(delayOf(town, straight, oncoming)).toBeLessThan(1);
  });

  it('nobody waits forever, however full the main road is', () => {
    const town = new Town([
      into(WEST, { highwayType: 'secondary' }),
      into(NORTH),
      outTo(EAST),
      outTo(SOUTH),
    ]);
    const main = stream(town, WEST, EAST, 400);
    const [side] = town.queue(NORTH, CENTRE, SOUTH, 1, { position: 200 });
    // Patience is 40 s; then somebody lets the car in.
    expect(delayOf(town, side, main)).toBeLessThan(70);
  });
});

describe('a roundabout', () => {
  // Clockwise on the map with y down, so the ring turns to the left of an
  // arriving car: west → south → east → north.
  const [w, s, e, n] = [at(-20, 0), at(0, 20), at(20, 0), at(0, -20)];
  const ring: TestRoad = {
    through: [w, s, e, n, w],
    highwayType: 'primary',
    maxSpeed: 30,
    roundabout: true,
    oneWay: true,
  };
  const arm = (from: Vertex, to: Vertex): TestRoad => ({
    through: [from, to],
    highwayType: 'primary',
    maxSpeed: 50,
  });
  const town = new Town([
    ring,
    arm(at(-300, 0), w),
    arm(at(0, 300), s),
    arm(at(300, 0), e),
    arm(at(0, -300), n),
  ]);

  it('is entered only when the ring is free', () => {
    const [south] = town.queue(at(0, 300), s, at(300, 0), 1, {
      position: 230,
    });
    // They drive past the southern entry on the ring.
    const others = town.queue(at(-300, 0), w, at(300, 0), 12, {
      position: 250,
    });
    expect(delayOf(town, south, others)).toBeGreaterThan(3);
  });

  it('does not lock itself up when all arms are full', () => {
    const [W, S, E, N] = [at(-300, 0), at(0, 300), at(300, 0), at(0, -300)];
    // Everybody drives three quarters of the ring.
    const engine = town.start([
      ...town.queue(W, w, N, 35),
      ...town.queue(S, s, W, 35),
      ...town.queue(E, e, S, 35),
      ...town.queue(N, n, E, 35),
    ]);
    runUntilEmpty(engine, 1500);
    expect(engine.freedCars).toBe(0);
  });
});

describe('a full road behind a junction', () => {
  it('is no reason to stand in the way of those who cross', () => {
    // The road to the east crawls; the one to the south is free.
    const town = new Town([
      into(WEST, { highwayType: 'secondary' }),
      into(NORTH),
      outTo(EAST, { maxSpeed: 5 }),
      outTo(SOUTH),
    ]);
    const east = town.link(CENTRE, EAST);
    const west = town.queue(WEST, CENTRE, EAST, 40);
    const north = town.queue(NORTH, CENTRE, SOUTH, 20);
    const engine = town.start([...west, ...north]);
    const isGoingSouth = new Set(north);
    let isFull = false;
    runUntilEmpty(engine, 3000, () => {
      engine.trips.forEach((trip, car) => {
        if (engine.state[car] !== CarState.Driving) return;
        isFull ||= !isGoingSouth.has(trip) && engine.speed[car] === 0;
        // Its rear is still on the junction: it must be on the move.
        const isOnJunction =
          engine.link[car] === east && engine.position[car] < CAR_LENGTH + 1;
        if (isOnJunction) expect(engine.speed[car]).toBeGreaterThan(0.1);
      });
    });
    expect(isFull).toBe(true);
    const lastOf = (trips: Trip[]): number =>
      Math.max(...trips.map((t) => engine.arrivedAt[engine.trips.indexOf(t)]));
    expect(lastOf(north)).toBeLessThan(lastOf(west) / 2);
    expect(engine.freedCars).toBe(0);
  });
});

describe('a town full of cars', () => {
  it('empties without a car being let go, and crossing cars never meet', () => {
    const SIZE = 5;
    const BLOCK = 80;
    const roads: TestRoad[] = [];
    const last = (SIZE - 1) * BLOCK;
    for (let i = 0; i < SIZE; i++) {
      const along = Array.from({ length: SIZE }, (_, j) => j * BLOCK);
      const street = { highwayType: 'residential', maxSpeed: 40 };
      roads.push({ through: along.map((x) => at(x, i * BLOCK)), ...street });
      roads.push({ through: along.map((y) => at(i * BLOCK, y)), ...street });
    }
    const exits: [Vertex, Vertex][] = [
      [at(0, 0), at(-200, 0)],
      [at(last, last), at(last + 200, last)],
      [at(last, 0), at(last, -200)],
    ];
    for (const through of exits) {
      roads.push({ through, highwayType: 'primary', maxSpeed: 50 });
    }
    const town = new Town(roads);
    const { links, nodes } = town.network;
    const random = mulberry32(3);
    const trips: Trip[] = Array.from({ length: 700 }, () => {
      const inside = links.filter(({ roadType }) => roadType !== 'primary');
      return {
        departAt: random() * 300,
        link: inside[Math.floor(random() * inside.length)].id,
        position: 10 + random() * 50,
        route: Math.floor(random() * exits.length),
      };
    });
    const engine = town.start(trips);
    const { rules } = compileTrafficControl(town.network);
    /** Cars whose middle is on a junction, with the way they take. */
    const expectNoCollision = (): void => {
      const seen = nodes.map((): number[] => []);
      engine.trips.forEach((_, car) => {
        if (engine.state[car] !== CarState.Driving) return;
        const from = engine.previousLink[car];
        if (from < 0 || engine.position[car] > CAR_LENGTH / 2) return;
        const way = links[from].nextLinks.indexOf(engine.link[car]);
        const movement = rules.movementsFrom[from][way];
        if (movement) seen[movement.node].push(movement.id);
      });
      for (const ids of seen) {
        for (const id of ids) {
          const { crosses } = rules.movements[id];
          expect(ids.some((other) => crosses.includes(other))).toBe(false);
        }
      }
    };
    let atOnce = 0;
    runUntilEmpty(engine, 4000, () => {
      expectNoCollision();
      atOnce = Math.max(atOnce, engine.countStates()[CarState.Driving]);
    });
    expect(atOnce).toBeGreaterThan(200);
    expect(engine.freedCars).toBe(0);
  }, 30_000);
});

describe('two divided roads that cross', () => {
  // Cars keep right, so the carriageways enclose a square of short roads.
  const crossing = (half: number, lanes: number) => {
    const [SW, SE] = [at(-half, half), at(half, half)];
    const [NW, NE] = [at(-half, -half), at(half, -half)];
    const arms = [
      { in: at(-300, half), out: at(-300, -half), first: SW, second: SE },
      { in: at(half, 300), out: at(-half, 300), first: SE, second: NE },
      { in: at(300, -half), out: at(300, half), first: NE, second: NW },
      { in: at(-half, -300), out: at(half, -300), first: NW, second: SW },
    ];
    const roads = arms.flatMap(({ in: start, first, second }, i) => [
      into(start, { through: [start, first], lanes }),
      into(first, { through: [first, second], lanes }),
      outTo(second, { through: [second, arms[(i + 2) % 4].out], lanes }),
    ]);
    return { town: new Town(roads), arms };
  };

  it.each([
    [7, 1],
    [7, 2],
    [8, 2],
    [10, 1],
    [10, 2],
    [12, 1],
  ])('never lock each other in: %i m, %i lanes', (half, lanes) => {
    const { town, arms } = crossing(half, lanes);
    const rng = mulberry32(1);
    // All at once, from everywhere; most of them turn left.
    const engine = town.start(
      arms.flatMap((arm, i) =>
        Array.from({ length: 40 }, (_, k) => {
          const to = arms[(i + (rng() < 0.7 ? 3 : 2)) % 4].out;
          const position = 285 - k * 7;
          return town.queue(arm.in, arm.first, to, 1, { position });
        }).flat(),
      ),
    );
    runUntilEmpty(engine, 1000);
    expect(engine.freedCars).toBe(0);
  });
});
