import { describe, expect, it } from 'vitest';
import type { VisibleWorldRect } from '../../../../ts/math/primitives/rect.js';
import { CarPlacement } from '../../../../ts/simulation/flow/carPlacement.js';
import type { PlacedCar } from '../../../../ts/simulation/flow/carPlacement.js';
import {
  FlowEngine,
  TICK_SECONDS,
} from '../../../../ts/simulation/flow/flowEngine.js';
import { compileRoadNetwork } from '../../../../ts/simulation/flow/roadNetwork.js';
import type { RoadNetwork } from '../../../../ts/simulation/flow/roadNetwork.js';
import {
  buildRouteTrees,
  findCityExits,
} from '../../../../ts/simulation/flow/routing.js';
import {
  SPEED_BANDS,
  speedBand,
} from '../../../../ts/simulation/flow/speedBands.js';
import type { TestRoad, Vertex } from './flowTestGraph.js';
import { graphOf, linkBetween } from './flowTestGraph.js';

const EVERYWHERE: VisibleWorldRect = {
  minX: -1e6,
  minY: -1e6,
  maxX: 1e6,
  maxY: 1e6,
};
/** Middle of the right lane of a two-lane road (px from its centreline). */
const LANE = 25;

/** One car that leaves 10 m after the start of the link between two places. */
function oneCar(
  from: Vertex,
  to: Vertex,
  ...roads: TestRoad[]
): { network: RoadNetwork; engine: FlowEngine; placement: CarPlacement } {
  const network = compileRoadNetwork(graphOf(...roads));
  const trees = buildRouteTrees(network, findCityExits(network));
  const link = linkBetween(network, from, to).id;
  const route = trees.findIndex((tree) =>
    Number.isFinite(tree.secondsToExit[link]),
  );
  const engine = new FlowEngine(network, trees, [
    { departAt: 0, link, position: 10, route },
  ]);
  return { network, engine, placement: new CarPlacement(network) };
}

/** The way the car points, as a unit vector. */
const heading = ({ angle }: PlacedCar): [number, number] => [
  -Math.sin(angle),
  -Math.cos(angle),
];

const ROAD = { highwayType: 'primary', maxSpeed: 50 };

describe('CarPlacement', () => {
  it('keeps to the right and looks ahead, in both directions', () => {
    const west: Vertex = [0, 0];
    const east: Vertex = [7000, 0];
    for (const [from, to, side, direction] of [
      [west, east, LANE, 1],
      [east, west, -LANE, -1],
    ] as const) {
      const { engine, placement } = oneCar(from, to, {
        ...ROAD,
        through: [west, east],
      });
      engine.step();
      const [car] = placement.carsIn(engine, EVERYWHERE);
      expect(car.y).toBeCloseTo(side);
      expect(heading(car)[0]).toBeCloseTo(direction);
      expect(heading(car)[1]).toBeCloseTo(0);
      // 10 m to the front bumper, and the middle is half a car behind it.
      expect(Math.abs(car.x - from[0])).toBeCloseTo((10 - 2.25) * 14, 0);
    }
  });

  it('uses the rightmost of several lanes', () => {
    const { engine, placement } = oneCar([0, 0], [7000, 0], {
      ...ROAD,
      through: [
        [0, 0],
        [7000, 0],
      ],
      oneWay: true,
      lanes: 3,
    });
    engine.step();
    expect(placement.carsIn(engine, EVERYWHERE)[0].y).toBeCloseTo(50);
  });

  it('shows a car only while its road is in view', () => {
    const { engine, placement } = oneCar([0, 0], [7000, 0], {
      ...ROAD,
      through: [
        [0, 0],
        [7000, 0],
      ],
    });
    expect(placement.carsIn(engine, EVERYWHERE)).toHaveLength(0);
    engine.step();
    expect(placement.carsIn(engine, EVERYWHERE)).toHaveLength(1);
    const elsewhere = { minX: 0, maxX: 7000, minY: 2000, maxY: 3000 };
    expect(placement.carsIn(engine, elsewhere)).toHaveLength(0);
  });

  it('moves smoothly between two steps', () => {
    const { engine, placement } = oneCar([0, 0], [7000, 0], {
      ...ROAD,
      through: [
        [0, 0],
        [7000, 0],
      ],
    });
    engine.advance(10);
    const x = (): number => placement.carsIn(engine, EVERYWHERE)[0].x;
    const start = x();
    engine.advance(TICK_SECONDS / 2);
    const middle = x();
    engine.advance(TICK_SECONDS / 2);
    const end = x();
    expect(end - start).toBeGreaterThan(1);
    expect((middle - start) / (end - start)).toBeCloseTo(0.5, 1);
  });

  it('takes a corner in a curve, without a jump or a spin', () => {
    // East, then south out of the city; a side road makes the corner a node.
    const corner: Vertex = [2800, 0];
    const { network, engine, placement } = oneCar(
      [0, 0],
      corner,
      { through: [[0, 0], corner], highwayType: 'residential' },
      { ...ROAD, through: [corner, [2800, 5600]] },
    );
    expect(network.nodes.length).toBe(3);
    engine.step();
    let previous: PlacedCar | undefined;
    let turned = 0;
    while (true) {
      engine.advance(0.02);
      const [car] = placement.carsIn(engine, EVERYWHERE);
      if (!car) break;
      if (previous) {
        const moved = Math.hypot(car.x - previous.x, car.y - previous.y);
        // 50 km/h is 3.9 px in 0.02 s.
        expect(moved).toBeLessThan(6);
        const turn = Math.abs(
          Math.atan2(
            Math.sin(car.angle - previous.angle),
            Math.cos(car.angle - previous.angle),
          ),
        );
        expect(turn).toBeLessThan(0.2);
        turned += turn;
      }
      previous = car;
    }
    expect(engine.countStates()[3]).toBe(1);
    // A quarter turn altogether, not back and forth.
    expect(turned).toBeGreaterThan(Math.PI / 2 - 0.05);
    expect(turned).toBeLessThan(Math.PI / 2 + 0.3);
    expect(heading(previous!)[1]).toBeCloseTo(1);
  });
});

describe('speedBand', () => {
  it('compares a car with the speed of its road', () => {
    const free = SPEED_BANDS.length - 1;
    expect(speedBand(0, 14)).toBe(0);
    expect(speedBand(8, 8)).toBe(free);
    expect(speedBand(8, 25)).toBeLessThan(free);
    expect(speedBand(20, 14)).toBe(free);
  });
});
