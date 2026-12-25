import { describe, expect, it } from 'vitest';
import { Point } from '../../../../ts/math/primitives/point.js';
import { mulberry32 } from '../../../../ts/math/utils.js';
import type {
  Demand,
  DemandBuilding,
  DemandOptions,
} from '../../../../ts/simulation/flow/demand.js';
import {
  createDemand,
  DEFAULT_DEMAND,
} from '../../../../ts/simulation/flow/demand.js';
import { compileRoadNetwork } from '../../../../ts/simulation/flow/roadNetwork.js';
import {
  buildRouteTrees,
  findCityExits,
} from '../../../../ts/simulation/flow/routing.js';
import type { TestRoad, Vertex } from './flowTestGraph.js';
import { graphOf, linkBetween } from './flowTestGraph.js';

/** 14 px = 1 m, so this road is 100 m long. */
const WEST: Vertex = [0, 0];
const EAST: Vertex = [1400, 0];
const EXIT: Vertex = [2800, 0];
const OUT_OF_TOWN: TestRoad = {
  through: [EAST, EXIT],
  highwayType: 'primary',
};

/** A square house with its centre at (x, y). */
function house(x: number, y: number, areaMeters = 380): DemandBuilding {
  const half = (Math.sqrt(areaMeters) * 14) / 2;
  return {
    center: new Point(x, y),
    base: {
      points: [
        new Point(x - half, y - half),
        new Point(x + half, y - half),
        new Point(x + half, y + half),
        new Point(x - half, y + half),
      ],
    },
  };
}

function demandOf(
  roads: TestRoad[],
  buildings: DemandBuilding[],
  options: Partial<DemandOptions> = {},
  seed = 1,
): Demand & { network: ReturnType<typeof compileRoadNetwork> } {
  const network = compileRoadNetwork(graphOf(...roads));
  const trees = buildRouteTrees(network, findCityExits(network));
  const demand = createDemand(
    network,
    trees,
    buildings,
    { ...DEFAULT_DEMAND, ...options },
    mulberry32(seed),
  );
  return { ...demand, network };
}

describe('createDemand: where cars start', () => {
  it('starts at the house, in the direction of the exit', () => {
    const { trips, network } = demandOf(
      [{ through: [WEST, EAST] }, OUT_OF_TOWN],
      [house(350, 200, 381)],
    );
    expect(trips).toHaveLength(1);
    expect(trips[0].link).toBe(linkBetween(network, WEST, EAST).id);
    expect(trips[0].position).toBeCloseTo(25);
    expect(trips[0].route).toBe(0);
  });

  it('measures along the link when the road was drawn the other way', () => {
    const { trips, network } = demandOf(
      [
        { through: [[700, 0], WEST] },
        { through: [[700, 0], EAST] },
        OUT_OF_TOWN,
      ],
      [house(1050, 200, 381)],
    );
    expect(trips[0].link).toBe(linkBetween(network, WEST, EAST).id);
    expect(trips[0].position).toBeCloseTo(75);
  });

  it('drives along a one-way street even when that is the long way', () => {
    const { trips, network } = demandOf(
      [
        { through: [EAST, WEST], oneWay: true },
        { through: [WEST, [0, 1400], [1400, 1400], EAST] },
        OUT_OF_TOWN,
      ],
      [house(1050, -200, 381)],
    );
    expect(network.links[trips[0].link].opposite).toBe(-1);
    expect(trips[0].position).toBeCloseTo(25);
  });

  it('lets no house open onto a highway', () => {
    const { trips, network } = demandOf(
      [
        { through: [WEST, EAST] },
        OUT_OF_TOWN,
        {
          through: [
            [0, 700],
            [1400, 700],
          ],
          highwayType: 'trunk',
        },
      ],
      [house(700, 600, 381)],
    );
    expect(network.links[trips[0].link].roadType).toBeUndefined();
  });

  it('counts the buildings that send nobody', () => {
    const { trips, buildingsWithoutRoad, buildingsWithoutRoute } = demandOf(
      [
        { through: [WEST, EAST] },
        OUT_OF_TOWN,
        {
          through: [
            [0, 9000],
            [1400, 9000],
          ],
        },
      ],
      [house(700, 5000), house(700, 9100), house(700, 9200)],
    );
    expect(trips).toEqual([]);
    expect(buildingsWithoutRoad).toBe(1);
    expect(buildingsWithoutRoute).toBe(2);
  });
});

describe('createDemand: how many cars', () => {
  const roads: TestRoad[] = [{ through: [WEST, EAST] }, OUT_OF_TOWN];
  const carsOf = (area: number, count: number, seed?: number): number =>
    demandOf(
      roads,
      Array.from({ length: count }, () => house(700, 200, area)),
      {},
      seed,
    ).trips.length;

  it('sends one car per 380 m² of ground', () => {
    // 1 mm² over, so that no draw depends on the last bit of the area.
    expect(carsOf(3 * 380 + 1e-6, 10)).toBe(30);
  });

  it('caps a building that is too large for a home', () => {
    expect(carsOf(20_000, 1)).toBe(10);
  });

  it('small houses send their share of cars', () => {
    const cars = carsOf(190, 1000);
    expect(cars).toBeGreaterThan(450);
    expect(cars).toBeLessThan(550);
  });
});

describe('createDemand: when cars leave', () => {
  const { trips } = demandOf(
    [{ through: [WEST, EAST] }, OUT_OF_TOWN],
    Array.from({ length: 400 }, () => house(700, 200, 5000)),
  );
  const leavingBetween = (from: number, to: number): number =>
    trips.filter(
      ({ departAt }) =>
        departAt >= (8 * 60 + from) * 60 && departAt < (8 * 60 + to) * 60,
    ).length;

  it('only inside the window, in order', () => {
    expect(trips.length).toBe(4000);
    expect(leavingBetween(0, 60)).toBe(4000);
    trips.slice(1).forEach((trip, i) => {
      expect(trip.departAt).toBeGreaterThanOrEqual(trips[i].departAt);
    });
  });

  it('mostly around the peak', () => {
    const peak = leavingBetween(15, 25);
    expect(peak).toBeGreaterThan(2 * leavingBetween(0, 10));
    expect(peak).toBeGreaterThan(2 * leavingBetween(50, 60));
    // A third of the window lies before the peak, and a third of the cars.
    expect(leavingBetween(0, 20) / 4000).toBeCloseTo(1 / 3, 1);
  });

  it('all at once when the window has no width', () => {
    const now = { windowStart: 100, windowPeak: 100, windowEnd: 100 };
    const { trips: together } = demandOf(
      [{ through: [WEST, EAST] }, OUT_OF_TOWN],
      [house(700, 200, 1200)],
      now,
    );
    expect(together.every((trip) => trip.departAt === 100)).toBe(true);
  });

  it('repeats with the same seed and differs with another', () => {
    const run = (seed: number): Demand['trips'] =>
      demandOf(
        [{ through: [WEST, EAST] }, OUT_OF_TOWN],
        [house(700, 200, 1200)],
        {},
        seed,
      ).trips;
    expect(run(5)).toEqual(run(5));
    expect(run(5)).not.toEqual(run(6));
  });
});

describe('createDemand: the shape of the peak', () => {
  const near = (peakShape: DemandOptions['peakShape']): number => {
    const { trips } = demandOf(
      [{ through: [WEST, EAST] }, OUT_OF_TOWN],
      Array.from({ length: 300 }, () => house(700, 200, 3800)),
      { peakShape },
    );
    const { windowStart, windowEnd, windowPeak } = DEFAULT_DEMAND;
    for (const { departAt } of trips) {
      expect(departAt).toBeGreaterThanOrEqual(windowStart);
      expect(departAt).toBeLessThanOrEqual(windowEnd);
    }
    const isNear = trips.filter(
      ({ departAt }) => Math.abs(departAt - windowPeak) < 300,
    );
    return isNear.length / trips.length;
  };

  it('is flat, a peak, or a sharp one', () => {
    // Ten of sixty minutes.
    expect(near('even')).toBeCloseTo(1 / 6, 1);
    expect(near('normal')).toBeGreaterThan(1.5 * near('even'));
    expect(near('sharp')).toBeGreaterThan(1.5 * near('normal'));
  });
});

describe('createDemand: shares of the exits', () => {
  const [LEFT, MIDDLE, RIGHT]: Vertex[] = [
    [0, 0],
    [14000, 0],
    [28000, 0],
  ];
  const roads: TestRoad[] = [
    { through: [LEFT, MIDDLE], highwayType: 'primary' },
    { through: [MIDDLE, RIGHT], highwayType: 'primary' },
    { through: [MIDDLE, [14000, 7000]] },
  ];
  // Evenly along the road; most of them nearer the left end.
  const houses = Array.from({ length: 200 }, (_, i) =>
    house(500 + i * 90, 200, 3800),
  );
  const town = (exitShares: number[] | null): Demand =>
    demandOf(roads, houses, { exitShares });
  const carsTo = ({ trips }: Demand, route: number): number =>
    trips.filter((trip) => trip.route === route).length;
  const nearest = town(null);

  it('are met, whatever the numbers add up to', () => {
    for (const [a, b] of [
      [3, 1],
      [10, 90],
      [50, 50],
    ]) {
      const demand = town([a, b]);
      expect(carsTo(demand, 0) / demand.trips.length).toBeCloseTo(
        a / (a + b),
        1,
      );
    }
  });

  it('send those who live nearest to each exit', () => {
    const { trips } = town([50, 50]);
    // Hardly anybody drives past somebody who drives the other way.
    const wrong = trips.filter(
      (trip) =>
        nearest.trips.find((other) => other.departAt === trip.departAt)!
          .route !== trip.route,
    );
    const moved = Math.abs(carsTo(nearest, 0) - trips.length / 2);
    expect(wrong.length).toBeLessThan(moved + trips.length * 0.05);
  });

  it('close an exit with 0, and count for nothing if all are 0', () => {
    expect(carsTo(town([0, 7]), 0)).toBe(0);
    expect(town([0, 0]).trips).toEqual(nearest.trips);
  });

  it('change no departure', () => {
    const times = ({ trips }: Demand) => trips.map(({ departAt }) => departAt);
    expect(times(town([10, 90]))).toEqual(times(nearest));
  });
});

describe('createDemand: a closed road', () => {
  it('takes away only the cars that have no way out left', () => {
    const [A, B, C]: Vertex[] = [WEST, EAST, EXIT];
    const network = compileRoadNetwork(
      graphOf(
        { through: [A, B] },
        { through: [B, C], highwayType: 'primary' },
        { through: [B, [1400, 1400]] },
      ),
    );
    const exits = findCityExits(network);
    const houses = [
      house(300, 200, 1900),
      house(1300, 900, 1900),
      house(500, 200, 1900),
    ];
    const run = (closed: number[]): Demand =>
      createDemand(
        network,
        buildRouteTrees(network, exits, new Set(closed)),
        houses,
        DEFAULT_DEMAND,
        mulberry32(1),
      );
    const open = run([]);
    // Who lives on a closed road can still drive out of it.
    const ownRoad = [linkBetween(network, A, B), linkBetween(network, B, A)];
    expect(run(ownRoad.map(({ id }) => id))).toEqual(open);
    const wayOut = run([linkBetween(network, B, C).id]);
    expect(wayOut.trips).toEqual([]);
    expect(wayOut.buildingsWithoutRoute).toBe(3);
  });
});
