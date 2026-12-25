/**
 * Where the time is lost: a narrow place, a queue over several roads, and the
 * list that names the culprit.
 */
import { describe, expect, it } from 'vitest';
import type { Trip } from '../../../../ts/simulation/flow/demand.js';
import {
  FlowEngine,
  TICK_SECONDS,
} from '../../../../ts/simulation/flow/flowEngine.js';
import {
  FlowMetrics,
  SAMPLE_SECONDS,
} from '../../../../ts/simulation/flow/flowMetrics.js';
import type { RoadNetwork } from '../../../../ts/simulation/flow/roadNetwork.js';
import { compileRoadNetwork } from '../../../../ts/simulation/flow/roadNetwork.js';
import {
  buildRouteTrees,
  findCityExits,
} from '../../../../ts/simulation/flow/routing.js';
import type { RoadSign } from '../../../../ts/simulation/flow/trafficControl.js';
import { compileTrafficControl } from '../../../../ts/simulation/flow/trafficControl.js';
import { findWorstPlaces } from '../../../../ts/simulation/flow/worstPlaces.js';
import type { TestRoad, Vertex } from './flowTestGraph.js';
import { graphOf, linkBetween, metres as at } from './flowTestGraph.js';

const road = (
  from: Vertex,
  to: Vertex,
  metadata: Partial<TestRoad> = {},
): TestRoad => ({
  through: [from, to],
  highwayType: 'residential',
  maxSpeed: 50,
  oneWay: true,
  lanes: 1,
  ...metadata,
});

class Town {
  readonly network: RoadNetwork;
  readonly metrics: FlowMetrics;
  readonly #lights: RoadSign[];

  constructor(roads: TestRoad[], lights: RoadSign[] = []) {
    this.#lights = lights;
    this.network = compileRoadNetwork(graphOf(...roads));
    this.metrics = new FlowMetrics(this.network, this.control);
  }

  link(from: Vertex, to: Vertex): number {
    return linkBetween(this.network, from, to).id;
  }

  /** @param starts - Link, metres from its start, and seconds. */
  run(starts: [link: number, position: number, at: number][], seconds: number) {
    const trees = buildRouteTrees(this.network, findCityExits(this.network));
    const trips: Trip[] = starts
      .map(([link, position, departAt]) => ({
        link,
        position,
        departAt,
        route: 0,
      }))
      .sort((a, b) => a.departAt - b.departAt);
    const engine = new FlowEngine(this.network, trees, trips, 0, this.control);
    let steps = 0;
    this.metrics.sample(engine);
    engine.advance(seconds, () => {
      if (++steps % Math.round(SAMPLE_SECONDS / TICK_SECONDS) === 0) {
        this.metrics.sample(engine);
      }
    });
    return engine;
  }

  get control() {
    return compileTrafficControl(this.network, {
      lights: this.#lights,
      givesWay: [],
    });
  }

  worst(count = 5) {
    return findWorstPlaces(this.network, this.metrics, this.control, count);
  }
}

describe('FlowMetrics', () => {
  it('counts next to nothing for a car that drives freely', () => {
    const [A, B] = [at(0, 0), at(2000, 0)];
    const town = new Town([road(A, B, { highwayType: 'primary' })]);
    const link = town.link(A, B);
    town.run([[link, 5, 0]], 120);
    // Only the seconds it needs to get up to speed.
    expect(town.metrics.spent[link]).toBeGreaterThan(100);
    expect(town.metrics.lost[link]).toBeLessThan(12);
    expect(town.metrics.speedShare(link)).toBeGreaterThan(0.9);
    expect(town.worst()).toEqual([]);
  });

  it('has one point a minute of the cars on the road', () => {
    const [A, B] = [at(0, 0), at(5000, 0)];
    const town = new Town([road(A, B, { highwayType: 'primary' })]);
    const link = town.link(A, B);
    town.run(
      [
        [link, 5, 0],
        [link, 5, 70],
      ],
      180,
    );
    expect(
      town.metrics.history.map(({ time, driving }) => [
        Math.round(time),
        driving,
      ]),
    ).toEqual([
      [0, 0],
      [60, 1],
      [120, 2],
      [180, 2],
    ]);
  });
});

describe('a queue', () => {
  const [A, B, C] = [at(0, 0), at(200, 0), at(1000, 0)];
  const roads = [
    road(A, B),
    road(B, C, { highwayType: 'primary' }),
    road(B, at(200, 900)),
  ];

  it('begins at a light far before the end of the road', () => {
    const lit = [
      { center: { x: 300 * 14, y: 0 }, directionVector: { x: 1, y: 0 } },
    ];
    const town = new Town(roads, lit);
    const start = town.link(A, B);
    town.run(
      Array.from({ length: 300 }, (_, i) => [start, 20 + (i % 9) * 18, i]),
      400,
    );
    const [worst] = town.worst();
    expect(worst).toMatchObject({ link: town.link(B, C), cause: 'light' });
    // It grows back over the junction, and is measured from the light.
    expect(worst.longestQueue).toBeGreaterThan(200);
    expect(worst.longestQueue).toBeLessThan(310);
  });

  it('is not as long as the road that its cars just turned into', () => {
    const town = new Town(roads);
    const start = town.link(A, B);
    // They start a car length apart, and drive off with nobody ahead.
    town.run(
      Array.from({ length: 6 }, (_, i) => [start, 190 - i * 8, 0]),
      60,
    );
    expect(Math.max(...town.metrics.longestQueue)).toBeLessThan(100);
  });
});

describe('the worst places', () => {
  /** Three lanes that become one, after four short streets of three lanes. */
  const [P0, P1, P2, P3, P4, OUT] = [0, 200, 400, 600, 800, 1400].map((x) =>
    at(x, 0),
  );
  const wide = { lanes: 3 };
  // A side street at every corner, so that each street is a road of its own.
  const side = ([x]: Vertex): TestRoad => ({
    ...road([x, 0], [x, 3000]),
    name: `Side ${x / 14}`,
  });
  const roads = [
    road(P0, P1, { ...wide, name: 'First' }),
    road(P1, P2, { ...wide, name: 'Second' }),
    road(P2, P3, { ...wide, name: 'Third' }),
    road(P3, P4, { ...wide, name: 'Fourth' }),
    road(P4, OUT, { highwayType: 'primary', name: 'Bridge' }),
    side(P1),
    side(P2),
    side(P3),
  ];

  const jam = (): Town => {
    const town = new Town(roads);
    const first = town.link(P0, P1);
    town.run(
      Array.from({ length: 300 }, (_, i) => [first, 20 + (i % 9) * 18, i]),
      500,
    );
    return town;
  };

  it('begin with the narrow place, not with the streets full of its queue', () => {
    const town = jam();
    const narrow = town.link(P3, P4);
    const { blamed, lost } = town.metrics;
    // The queue has grown over all the streets before it...
    expect(lost[town.link(P2, P3)]).toBeGreaterThan(600);
    expect(town.metrics.longestQueue[narrow]).toBeGreaterThan(400);
    // ...and its time is put down to its head.
    const [worst] = town.worst();
    expect(worst).toMatchObject({
      link: narrow,
      cause: 'narrow',
      street: 'Fourth',
      crossStreet: 'Bridge',
    });
    expect(worst.point).toMatchObject({ x: P4[0], y: 0 });
    expect(blamed[narrow]).toBeGreaterThan(lost[narrow]);
    expect(worst.lostSeconds).toBeGreaterThan(
      0.5 * blamed.reduce((sum, seconds) => sum + seconds, 0),
    );
  });

  it('put every lost second down to one place', () => {
    const { blamed, lost, spent } = jam().metrics;
    const sum = (values: Float64Array): number =>
      values.reduce((total, value) => total + value, 0);
    // The cars that cannot leave their houses come on top.
    expect(sum(blamed)).toBeGreaterThanOrEqual(sum(lost) - 1e-6);
    lost.forEach((seconds, link) =>
      expect(seconds).toBeLessThanOrEqual(spent[link] + 1e-6),
    );
  });

  it('name a traffic light, once for all roads that wait there', () => {
    const [CROSS, NORTH, WEST] = [at(400, 0), at(400, -400), at(0, 0)];
    const exit = at(900, 0);
    const town = new Town(
      [
        road(WEST, CROSS, { name: 'Main' }),
        road(NORTH, CROSS, { name: 'Hill' }),
        road(CROSS, exit, { highwayType: 'primary', name: 'Main' }),
      ],
      [
        { center: { x: 385 * 14, y: 0 }, directionVector: { x: 1, y: 0 } },
        {
          center: { x: 400 * 14, y: -15 * 14 },
          directionVector: { x: 0, y: 1 },
        },
      ],
    );
    const main = town.link(WEST, CROSS);
    const hill = town.link(NORTH, CROSS);
    town.run(
      Array.from({ length: 240 }, (_, i) => [
        i % 3 ? main : hill,
        20 + (i % 10) * 20,
        i,
      ]),
      600,
    );
    // The road after the light is a place of its own: cars speed up there.
    const places = town.worst().filter(({ point }) => point.x === CROSS[0]);
    expect(places).toHaveLength(1);
    expect(places[0]).toEqual(town.worst()[0]);
    expect(places[0].cause).toBe('light');
    expect([places[0].street, places[0].crossStreet].sort()).toEqual([
      'Hill',
      'Main',
    ]);
    expect(places[0].lostSeconds).toBeCloseTo(
      town.metrics.blamed[main] + town.metrics.blamed[hill],
      6,
    );
  });

  it('tell a fork from a junction', () => {
    const [FORK, LEFT, RIGHT] = [at(300, 0), at(900, -200), at(900, 200)];
    const town = new Town([
      road(at(0, 0), FORK),
      road(FORK, LEFT, { highwayType: 'primary' }),
      road(FORK, RIGHT, { highwayType: 'primary' }),
    ]);
    town.metrics.blamed[town.link(at(0, 0), FORK)] = 5000;
    expect(town.worst()[0].cause).toBe('fork');
  });

  it('take a missing name from the other roads that end there', () => {
    const [END, OUT_END] = [at(300, 0), at(900, 0)];
    const town = new Town([
      road(at(0, 0), END),
      road(at(300, -300), END, { name: 'Hill' }),
      road(END, OUT_END, { highwayType: 'primary', name: 'Hill' }),
    ]);
    const unnamed = town.link(at(0, 0), END);
    const hill = town.link(at(300, -300), END);
    town.metrics.blamed[unnamed] = 5000;
    town.metrics.blamed[hill] = 4000;
    const [place] = town.worst();
    expect(place).toMatchObject({
      link: unnamed,
      lostSeconds: 9000,
      street: 'Hill',
      crossStreet: undefined,
    });
  });

  it('are no more than asked for, worst first', () => {
    const town = jam();
    const all = town.worst(10);
    const losses = all.map(({ lostSeconds }) => lostSeconds);
    expect(losses).toEqual([...losses].sort((a, b) => b - a));
    expect(town.worst(1)).toEqual(all.slice(0, 1));
  });
});
