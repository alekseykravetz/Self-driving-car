import { describe, expect, it } from 'vitest';
import type { RoadNetwork } from '../../../../ts/world/traffic/roadNetwork.js';
import { compileRoadNetwork } from '../../../../ts/world/traffic/roadNetwork.js';
import type {
  SignalColor,
  SignalLight,
} from '../../../../ts/world/traffic/signalPlan.js';
import {
  compileSignals,
  Signals,
} from '../../../../ts/world/traffic/signalPlan.js';
import type { Vertex } from '../../simulation/flow/flowTestGraph.js';
import {
  graphOf,
  linkBetween,
  metres as at,
} from '../../simulation/flow/flowTestGraph.js';

const CENTRE = at(0, 0);
const [WEST, EAST] = [at(-200, 0), at(200, 0)];
const [NORTH, SOUTH] = [at(0, -200), at(0, 200)];

const crossing = compileRoadNetwork(
  graphOf(
    ...[WEST, EAST, NORTH, SOUTH].map((end) => ({ through: [end, CENTRE] })),
  ),
);

/** A light 6 m before the end of the road that comes from `from`. */
function lightFrom(from: Vertex, to: Vertex = CENTRE): SignalLight {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const length = Math.hypot(dx, dy);
  const directionVector = { x: dx / length, y: dy / length };
  return {
    center: {
      x: to[0] - directionVector.x * 6 * 14,
      y: to[1] - directionVector.y * 6 * 14,
    },
    directionVector,
  };
}

const approach = (network: RoadNetwork, from: Vertex): number =>
  linkBetween(network, from, CENTRE).id;

describe('compileSignals', () => {
  it('stops the road the light looks at, where the light stands', () => {
    const { stopAt, linkOfLight } = compileSignals(crossing, [lightFrom(WEST)]);
    const west = approach(crossing, WEST);
    expect(linkOfLight).toEqual([west]);
    expect(stopAt[west]).toBeCloseTo(194);
    expect(stopAt.filter((position) => !Number.isNaN(position)).length).toBe(1);
  });

  it('gives roads that meet head-on one phase, and the others another', () => {
    const { junctions } = compileSignals(
      crossing,
      [WEST, NORTH, EAST, SOUTH].map((from) => lightFrom(from)),
    );
    const links = (...ends: Vertex[]): number[] =>
      ends.map((end) => approach(crossing, end));
    expect(junctions).toEqual([[links(WEST, EAST), links(NORTH, SOUTH)]]);
  });

  it('keeps two junctions apart', () => {
    const far = at(400, 0);
    const network = compileRoadNetwork(
      graphOf(
        { through: [WEST, CENTRE] },
        { through: [CENTRE, far] },
        { through: [NORTH, CENTRE] },
        { through: [at(400, -200), far] },
        { through: [far, at(600, 0)] },
      ),
    );
    const { junctions } = compileSignals(network, [
      lightFrom(WEST),
      lightFrom(CENTRE, far),
    ]);
    expect(junctions.length).toBe(2);
  });

  it('finds a light above any lane of a wide road', () => {
    const network = compileRoadNetwork(
      graphOf({ through: [WEST, CENTRE], lanes: 6 }),
    );
    const lane = (offset: number, way: 1 | -1): SignalLight => ({
      center: { x: -100 * 14, y: offset },
      directionVector: { x: way, y: 0 },
    });
    const { linkOfLight } = compileSignals(network, [
      ...[25, 75, 125].map((offset) => lane(offset, 1)),
      ...[-25, -75, -125].map((offset) => lane(offset, -1)),
      lane(200, 1),
    ]);
    const [there, back] = [
      linkBetween(network, WEST, CENTRE).id,
      linkBetween(network, CENTRE, WEST).id,
    ];
    expect(linkOfLight).toEqual([there, there, there, back, back, back, -1]);
  });

  it('ignores a light that faces against a one-way road', () => {
    const network = compileRoadNetwork(
      graphOf({ through: [WEST, CENTRE], oneWay: true }),
    );
    const against = lightFrom(WEST);
    against.directionVector = { x: -1, y: 0 };
    const layout = compileSignals(network, [against]);
    expect(layout.linkOfLight).toEqual([-1]);
    expect(layout.junctions).toEqual([]);
    expect(new Signals(layout).colorOfLight(0)).toBe('off');
  });
});

describe('Signals', () => {
  const west = approach(crossing, WEST);
  const north = approach(crossing, NORTH);

  /** Seconds that the lights of the two links show each pair of colours. */
  function run(
    signals: Signals,
    seconds: number,
    isWanted: (link: number) => boolean,
  ): Map<string, number>[] {
    const [pairs, longest] = [
      new Map<string, number>(),
      new Map<string, number>(),
    ];
    let same = 0;
    let before = '';
    for (let tick = 0; tick < seconds * 5; tick++) {
      signals.step(0.2, isWanted);
      const pair = `${signals.colorOf(west)}/${signals.colorOf(north)}`;
      same = pair === before ? same + 0.2 : 0.2;
      before = pair;
      pairs.set(pair, (pairs.get(pair) ?? 0) + 0.2);
      longest.set(pair, Math.max(longest.get(pair) ?? 0, same));
    }
    return [pairs, longest];
  }

  it('never lets two directions go at once, and clears the junction', () => {
    const signals = new Signals(
      compileSignals(crossing, [lightFrom(WEST), lightFrom(NORTH)]),
    );
    const [pairs, longest] = run(signals, 600, () => true);
    expect([...pairs.keys()].sort()).toEqual([
      'green/red',
      'red/green',
      'red/red',
      'red/yellow',
      'yellow/red',
    ]);
    expect(longest.get('green/red')).toBeCloseTo(40);
    expect(longest.get('yellow/red')).toBeCloseTo(3);
    expect(longest.get('red/red')).toBeCloseTo(2);
    // Both sides are equally full, so they get the same time.
    const [first, second] = [pairs.get('green/red')!, pairs.get('red/green')!];
    expect(Math.abs(first - second)).toBeLessThan(45);
  });

  it('ends a green early when nobody uses it', () => {
    const signals = new Signals(
      compileSignals(crossing, [lightFrom(WEST), lightFrom(NORTH)]),
    );
    const [, longest] = run(signals, 60, (link) => link === north);
    expect(longest.get('green/red')!).toBeLessThan(7.1);
    // Nobody waits on the other side, so there is no reason to stop.
    expect(longest.get('red/green')!).toBeGreaterThan(45);
  });

  it('takes turns by the clock when the cars are not known', () => {
    const signals = new Signals(
      compileSignals(crossing, [lightFrom(WEST), lightFrom(NORTH)]),
    );
    const seconds = new Map<string, number>();
    // Two whole rounds of 40 s.
    for (let tick = 0; tick < 5 * 80; tick++) {
      signals.step(0.2);
      const pair = `${signals.colorOf(west)}/${signals.colorOf(north)}`;
      seconds.set(pair, (seconds.get(pair) ?? 0) + 0.2);
    }
    expect(seconds.get('green/red')).toBeCloseTo(30);
    expect(seconds.get('red/green')).toBeCloseTo(30);
    expect(seconds.get('yellow/red')).toBeCloseTo(6);
    expect(seconds.get('red/yellow')).toBeCloseTo(6);
    expect(seconds.get('red/red')).toBeCloseTo(8);
  });

  it('a light that stands alone turns red too, for pedestrians', () => {
    const signals = new Signals(compileSignals(crossing, [lightFrom(WEST)]));
    const seen = new Map<SignalColor, number>();
    for (let tick = 0; tick < 5 * 120; tick++) {
      signals.step(0.2, () => true);
      const color = signals.colorOfLight(0);
      seen.set(color, (seen.get(color) ?? 0) + 0.2);
    }
    expect(seen.get('red')!).toBeGreaterThan(20);
    expect(seen.get('green')!).toBeGreaterThan(60);
  });
});
