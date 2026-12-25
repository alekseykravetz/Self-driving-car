import { describe, expect, it } from 'vitest';
import { readSource } from '../../../../scripts/sources.mjs';
import type { GraphInfo } from '../../../../ts/math/graph/graph.js';
import { Graph } from '../../../../ts/math/graph/graph.js';
import {
  compileLanes,
  FAR_ENOUGH,
  planRouteLanes,
} from '../../../../ts/simulation/flow/lanePlan.js';
import {
  compileRoadNetwork,
  turnAngle,
} from '../../../../ts/simulation/flow/roadNetwork.js';
import {
  buildRouteTrees,
  findCityExits,
} from '../../../../ts/simulation/flow/routing.js';
import type { TestRoad, Vertex } from './flowTestGraph.js';
import { graphOf, linkBetween, metres as at } from './flowTestGraph.js';

const START = at(-300, 0);
const NODE = at(0, 0);
const AHEAD = at(300, 0);
const LEFT = at(0, -300);
const RIGHT = at(0, 300);

const road = (
  from: Vertex,
  to: Vertex,
  lanes: number,
  metadata: Partial<TestRoad> = {},
): TestRoad => ({
  through: [from, to],
  highwayType: 'residential',
  oneWay: true,
  lanes,
  ...metadata,
});

/** Per lane of the first road, from the left: the lanes it leads to. */
function waysTo(to: Vertex, ...roads: TestRoad[]): string[] {
  const network = compileRoadNetwork(graphOf(...roads));
  const { firstLane, ways } = compileLanes(network);
  const link = linkBetween(network, START, NODE);
  const next = linkBetween(network, NODE, to);
  const turn = link.nextLinks.indexOf(next.id);
  return Array.from({ length: link.lanes }, (_, lane) => {
    const way = ways[firstLane[link.id] + lane][turn];
    if (!way) return '-';
    const first = way.leftmost - firstLane[next.id];
    const last = way.rightmost - firstLane[next.id];
    return first === last ? `${first}` : `${first}..${last}`;
  });
}

describe('which lane leads where', () => {
  it('at a crossing: left from the left, right from the right', () => {
    const roads = [
      road(START, NODE, 3),
      road(NODE, LEFT, 1),
      road(NODE, AHEAD, 3),
      road(NODE, RIGHT, 1),
    ];
    expect(waysTo(LEFT, ...roads)).toEqual(['0', '-', '-']);
    expect(waysTo(AHEAD, ...roads)).toEqual(['0', '1', '2']);
    expect(waysTo(RIGHT, ...roads)).toEqual(['-', '-', '0']);
  });

  it('gives a turn the lanes that do not go straight on', () => {
    const roads = [
      road(START, NODE, 3),
      road(NODE, LEFT, 2),
      road(NODE, AHEAD, 1),
    ];
    expect(waysTo(LEFT, ...roads)).toEqual(['0', '1', '-']);
    expect(waysTo(AHEAD, ...roads)).toEqual(['-', '-', '0']);
  });

  it('where a road ends, one half turns left and one right', () => {
    const roads = [
      road(START, NODE, 3),
      road(NODE, LEFT, 2),
      road(NODE, RIGHT, 2),
    ];
    expect(waysTo(LEFT, ...roads)).toEqual(['0', '1', '-']);
    expect(waysTo(RIGHT, ...roads)).toEqual(['-', '0', '1']);
  });

  it('where a road gets narrower, the left lane ends', () => {
    expect(waysTo(AHEAD, road(START, NODE, 2), road(NODE, AHEAD, 1))).toEqual([
      '-',
      '0',
    ]);
  });

  it('where a road gets wider, the new lanes open on the left', () => {
    expect(waysTo(AHEAD, road(START, NODE, 2), road(NODE, AHEAD, 4))).toEqual([
      '0..2',
      '3',
    ]);
  });

  it('a ring may be left from any lane', () => {
    const ring = { roundabout: true };
    const roads = [
      road(START, NODE, 2, ring),
      road(NODE, AHEAD, 2, ring),
      road(NODE, RIGHT, 1),
    ];
    expect(waysTo(RIGHT, ...roads)).toEqual(['0', '0']);
    expect(waysTo(AHEAD, ...roads)).toEqual(['0', '1']);
  });
});

describe('the lanes of a route', () => {
  const exit = { highwayType: 'primary' };

  /** `[next lane, reach]` per lane of the first road, on the way to `to`. */
  function planTo(to: Vertex, roads: TestRoad[]): [number, number][] {
    const network = compileRoadNetwork(graphOf(...roads));
    const plan = compileLanes(network);
    const tree = buildRouteTrees(network, findCityExits(network)).find(
      ({ exit: { link } }) => {
        const { point } = network.nodes[network.links[link].to];
        return point.x === to[0] && point.y === to[1];
      },
    )!;
    const { nextLane, reach } = planRouteLanes(network, plan, tree);
    const [start] = network.links;
    return Array.from({ length: start.lanes }, (_, lane) => {
      const id = plan.firstLane[start.id] + lane;
      const next = nextLane[id];
      return [
        next < 0 ? -1 : next - plan.firstLane[plan.linkOf[next]],
        Math.round(reach[id]),
      ];
    });
  }

  /** Two lanes, then a crossing `length` metres later with a left turn. */
  const leftTurnAfter = (length: number): TestRoad[] => [
    road(at(-300, 0), at(0, 0), 2),
    road(at(0, 0), at(0, 300), 1),
    road(at(0, 0), at(length, 0), 2),
    road(at(length, 0), at(length, -300), 1, exit),
    road(at(length, 0), at(length + 300, 0), 2, exit),
  ];

  it('knows how far each lane is the right one', () => {
    expect(planTo(at(100, -300), leftTurnAfter(100))).toEqual([
      [0, FAR_ENOUGH],
      [1, 100],
    ]);
    expect(planTo(at(400, 0), leftTurnAfter(100))).toEqual([
      [0, FAR_ENOUGH],
      [1, FAR_ENOUGH],
    ]);
  });

  it('does not lead into a wrong lane that is too short to leave', () => {
    expect(planTo(at(15, -300), leftTurnAfter(15))).toEqual([
      [0, FAR_ENOUGH],
      [-1, 0],
    ]);
  });
});

describe('the lanes of the bundled city', () => {
  const { graph } = JSON.parse(
    readSource('store/world/Ashkelon_city.world'),
  ) as { graph: GraphInfo };
  const network = compileRoadNetwork(Graph.load(graph));
  const plan = compileLanes(network);

  it('leads everywhere, and lanes cross only where a ring is left', () => {
    let checked = 0;
    for (const link of network.links) {
      const lanes = plan.ways.slice(
        plan.firstLane[link.id],
        plan.firstLane[link.id + 1],
      );
      link.nextLinks.forEach((next, turn) => {
        const ways = lanes.map((way) => way[turn]);
        expect(ways.some((way) => way !== null)).toBe(true);
        for (const way of ways) {
          if (!way) continue;
          expect(plan.linkOf[way.leftmost]).toBe(next);
          expect(plan.linkOf[way.rightmost]).toBe(next);
          expect(way.usual).toBeGreaterThanOrEqual(way.leftmost);
          expect(way.usual).toBeLessThanOrEqual(way.rightmost);
        }
      });
      if (link.roundabout) continue;
      const angles = link.nextLinks.map((next) =>
        turnAngle(link, network.links[next]),
      );
      for (let left = 0; left < lanes.length; left++) {
        for (let right = left + 1; right < lanes.length; right++) {
          angles.forEach((angle, turn) =>
            angles.forEach((other, otherTurn) => {
              const a = lanes[left][turn];
              const b = lanes[right][otherTurn];
              if (!a || !b) return;
              checked++;
              // The lane on the left never turns further to the right.
              if (turn !== otherTurn) expect(angle).toBeLessThan(other);
              else expect(a.rightmost).toBeLessThan(b.leftmost);
            }),
          );
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it('every route has a lane to its exit on every road', () => {
    for (const tree of buildRouteTrees(network, findCityExits(network))) {
      const { nextLane } = planRouteLanes(network, plan, tree);
      for (const { id } of network.links) {
        if (tree.nextLink[id] < 0) continue;
        const ofLink = nextLane.slice(
          plan.firstLane[id],
          plan.firstLane[id + 1],
        );
        expect(ofLink.some((lane) => lane >= 0)).toBe(true);
      }
    }
  });
});
