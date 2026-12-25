/**
 * Growth guards for the traffic-flow set-up, in the style of
 * tests/unit/benchmark/complexity.test.ts: it runs once per opened city, so it
 * must stay near-linear. Timing is flaky; these count operations on a road
 * grid and on one about four times its size.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Graph } from '../../../../ts/math/graph/graph.js';
import { MinHeap } from '../../../../ts/math/minHeap.js';
import { Point } from '../../../../ts/math/primitives/point.js';
import { Segment } from '../../../../ts/math/primitives/segment.js';
import {
  createDemand,
  DEFAULT_DEMAND,
} from '../../../../ts/simulation/flow/demand.js';
import { compileRoadNetwork } from '../../../../ts/simulation/flow/roadNetwork.js';
import {
  buildRouteTree,
  findCityExits,
} from '../../../../ts/simulation/flow/routing.js';
import { compileTrafficControl } from '../../../../ts/simulation/flow/trafficControl.js';
import type { TestRoad, Vertex } from './flowTestGraph.js';
import { graphOf } from './flowTestGraph.js';

const SMALL = 8;
const LARGE = 16;

/** A k×k street grid with a bend in every street and one road out of it. */
function makeCity(k: number): Graph {
  const roads: TestRoad[] = [];
  const street = (from: Vertex, to: Vertex): void => {
    const bend: Vertex = [(from[0] + to[0]) / 2 + 20, (from[1] + to[1]) / 2];
    roads.push({ through: [from, bend, to], highwayType: 'residential' });
  };
  for (let row = 0; row < k; row++) {
    for (let col = 0; col < k; col++) {
      const here: Vertex = [col * 400, row * 400];
      if (col + 1 < k) street(here, [here[0] + 400, here[1]]);
      if (row + 1 < k) street(here, [here[0], here[1] + 400]);
    }
  }
  const corner: Vertex = [0, 0];
  roads.push({ through: [corner, [-400, 0]], highwayType: 'primary' });
  return graphOf(...roads);
}

/**
 * Counts every read of one property on every item, so any scan of the list is
 * seen, however it is written.
 */
function countReads<T extends object>(
  items: readonly T[],
  key: keyof T,
  run: () => void,
): number {
  let reads = 0;
  for (const item of items) {
    const value = item[key];
    Object.defineProperty(item, key, {
      get: () => {
        reads++;
        return value;
      },
    });
  }
  run();
  return reads;
}

describe('complexity: the flow set-up stays near-linear', () => {
  afterEach(() => vi.restoreAllMocks());

  const sizeRatio =
    makeCity(LARGE).segments.length / makeCity(SMALL).segments.length;

  it('the two cities differ by ~4× (test precondition)', () => {
    expect(sizeRatio).toBeGreaterThan(4);
    expect(sizeRatio).toBeLessThan(5);
  });

  it('compileRoadNetwork', () => {
    const reads = (k: number): number => {
      const graph = makeCity(k);
      return countReads(graph.segments, 'p1', () => compileRoadNetwork(graph));
    };
    const small = reads(SMALL);
    expect(small).toBeGreaterThan(0); // the counter really sees the work
    expect(reads(LARGE) / small).toBeLessThanOrEqual(sizeRatio * 1.5);
  });

  it('buildRouteTree', () => {
    const work = (k: number): number => {
      const network = compileRoadNetwork(makeCity(k));
      const [exit] = findCityExits(network);
      const push = vi.spyOn(MinHeap.prototype, 'push');
      const reads = countReads(network.links, 'travelSeconds', () =>
        buildRouteTree(network, exit),
      );
      const pushes = push.mock.calls.length;
      push.mockRestore();
      return reads + pushes;
    };
    const small = work(SMALL);
    expect(small).toBeGreaterThan(0);
    expect(work(LARGE) / small).toBeLessThanOrEqual(sizeRatio * 1.5);
  });

  it('compileTrafficControl', () => {
    const work = (k: number): [ofLights: number, ofLinks: number] => {
      const network = compileRoadNetwork(makeCity(k));
      // Every fourth junction has lights, so each is a junction of its own.
      const lights = network.links
        .map(({ points }) => points.slice(-2))
        .filter(([, { x, y }]) => x % 1600 === 0 && y % 1600 === 0)
        .map(([from, to]) => {
          const length = Math.hypot(to.x - from.x, to.y - from.y);
          const x = (to.x - from.x) / length;
          const y = (to.y - from.y) / length;
          return {
            center: { x: to.x - x * 60, y: to.y - y * 60 },
            directionVector: { x, y },
          };
        });
      let ofLights = 0;
      const ofLinks = countReads(network.links, 'points', () => {
        ofLights = countReads(lights, 'center', () => {
          const { signals } = compileTrafficControl(network, {
            lights,
            givesWay: [],
          });
          expect(signals.junctions.length).toBe((k / 4) ** 2);
        });
      });
      return [ofLights, ofLinks];
    };
    const large = work(LARGE);
    work(SMALL).forEach((small, i) => {
      expect(small).toBeGreaterThan(0);
      expect(large[i] / small).toBeLessThanOrEqual(sizeRatio * 1.5);
    });
  });

  it('createDemand', () => {
    const work = (k: number): number => {
      const network = compileRoadNetwork(makeCity(k));
      const trees = [buildRouteTree(network, findCityExits(network)[0])];
      const corner = new Point(0, 0);
      const buildings = Array.from({ length: k * k }, (_, i) => ({
        center: new Point((i % k) * 400 + 100, Math.floor(i / k) * 400 + 60),
        base: { points: [corner] },
      }));
      const measured = vi.spyOn(Segment.prototype, 'distanceToPoint');
      createDemand(network, trees, buildings, DEFAULT_DEMAND, () => 0.5);
      const calls = measured.mock.calls.length;
      measured.mockRestore();
      return calls;
    };
    const small = work(SMALL);
    expect(small).toBeGreaterThan(0);
    expect(work(LARGE) / small).toBeLessThanOrEqual(sizeRatio * 1.5);
  });
});
