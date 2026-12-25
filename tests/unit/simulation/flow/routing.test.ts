import { describe, expect, it } from 'vitest';
import { readSource } from '../../../../scripts/sources.mjs';
import type { GraphInfo } from '../../../../ts/math/graph/graph.js';
import { Graph } from '../../../../ts/math/graph/graph.js';
import type { RoadNetwork } from '../../../../ts/simulation/flow/roadNetwork.js';
import { compileRoadNetwork } from '../../../../ts/simulation/flow/roadNetwork.js';
import type { RouteTree } from '../../../../ts/simulation/flow/routing.js';
import {
  buildRouteTree,
  buildRouteTrees,
  fastestRouteTree,
  findCityExits,
} from '../../../../ts/simulation/flow/routing.js';
import type { Vertex } from './flowTestGraph.js';
import { graphOf, linkBetween } from './flowTestGraph.js';

const WEST: Vertex = [0, 0];
const MIDDLE: Vertex = [700, 0];
const EAST: Vertex = [1400, 0];
const SOUTH: Vertex = [700, 700];

/** Drives the tree from a link to its end; the ids of the links taken. */
function follow(tree: RouteTree, start: number): number[] {
  const taken = [start];
  for (let link = tree.nextLink[start]; link >= 0; link = tree.nextLink[link]) {
    if (taken.includes(link)) throw new Error(`the route loops at ${link}`);
    taken.push(link);
  }
  return taken;
}

function exitPoints(network: RoadNetwork): number[][] {
  return findCityExits(network).map(({ node }) => {
    const { x, y } = network.nodes[node].point;
    return [x, y];
  });
}

describe('findCityExits', () => {
  it('finds the dead ends of major roads, not of streets', () => {
    const network = compileRoadNetwork(
      graphOf(
        { through: [WEST, MIDDLE, EAST], highwayType: 'primary' },
        { through: [MIDDLE, SOUTH], highwayType: 'residential' },
      ),
    );
    expect(exitPoints(network)).toEqual([[...WEST], [...EAST]]);
  });

  it('skips the carriageway that only leads into the city', () => {
    const network = compileRoadNetwork(
      graphOf(
        { through: [WEST, MIDDLE], highwayType: 'trunk', oneWay: true },
        { through: [MIDDLE, EAST], highwayType: 'trunk', oneWay: true },
      ),
    );
    expect(exitPoints(network)).toEqual([[...EAST]]);
  });

  it('finds none on a hand-drawn road without a type', () => {
    const network = compileRoadNetwork(graphOf({ through: [WEST, EAST] }));
    expect(findCityExits(network)).toEqual([]);
  });
});

describe('buildRouteTree', () => {
  it('prefers the faster road over the shorter one', () => {
    const detour: Vertex = [700, -300];
    const network = compileRoadNetwork(
      graphOf(
        { through: [[-700, 0], WEST], highwayType: 'residential' },
        // Straight but slow, or a detour at four times the speed.
        { through: [WEST, EAST], highwayType: 'residential', maxSpeed: 20 },
        { through: [WEST, detour, EAST], highwayType: 'primary', maxSpeed: 80 },
        { through: [EAST, [2100, 0]], highwayType: 'primary', maxSpeed: 80 },
      ),
    );
    const [exit] = findCityExits(network);
    const tree = buildRouteTree(network, exit);
    const start = linkBetween(network, [-700, 0], WEST);
    const route = follow(tree, start.id).map((id) => network.links[id]);

    expect(route.map((link) => link.roadType)).toEqual([
      'residential',
      'primary',
      'primary',
    ]);
    expect(tree.secondsToExit[start.id]).toBeCloseTo(
      route.reduce((sum, link) => sum + link.travelSeconds, 0),
    );
    expect(tree.nextLink[exit.link]).toBe(-1);
  });

  it('goes around when the short way is one-way against it', () => {
    const network = compileRoadNetwork(
      graphOf(
        { through: [EAST, WEST], oneWay: true },
        { through: [WEST, SOUTH, EAST] },
        { through: [EAST, [2100, 0]], highwayType: 'primary' },
        { through: [[-700, 0], WEST] },
      ),
    );
    const tree = buildRouteTree(network, findCityExits(network)[0]);
    const start = linkBetween(network, [-700, 0], WEST);
    expect(tree.nextLink[start.id]).toBe(linkBetween(network, WEST, EAST).id);
    expect(network.links[tree.nextLink[start.id]].points).toHaveLength(3);
  });

  it('leaves a roundabout at its own exit, going the right way round', () => {
    const [north, west, south, east]: Vertex[] = [
      [0, -200],
      [-200, 0],
      [0, 200],
      [200, 0],
    ];
    const network = compileRoadNetwork(
      graphOf(
        {
          through: [north, west, south, east, north],
          oneWay: true,
          roundabout: true,
        },
        { through: [south, [0, 900]] },
        { through: [west, [-900, 0]], highwayType: 'secondary' },
        { through: [east, [900, 0]] },
      ),
    );
    const tree = buildRouteTree(network, findCityExits(network)[0]);
    // West is next to south, but the ring is driven south → east → west.
    expect(follow(tree, linkBetween(network, [0, 900], south).id)).toEqual([
      linkBetween(network, [0, 900], south).id,
      linkBetween(network, south, east).id,
      linkBetween(network, east, west).id,
      linkBetween(network, west, [-900, 0]).id,
    ]);
  });

  it('marks a link with no way out as unreachable', () => {
    const network = compileRoadNetwork(
      graphOf(
        { through: [WEST, MIDDLE], highwayType: 'primary', oneWay: true },
        // One-way into a dead end, and an island nothing connects to.
        { through: [WEST, [0, 700]], oneWay: true },
        {
          through: [
            [5000, 0],
            [6000, 0],
          ],
        },
      ),
    );
    const trees = buildRouteTrees(network, findCityExits(network));
    expect(trees).toHaveLength(1);
    for (const lost of [
      linkBetween(network, WEST, [0, 700]),
      linkBetween(network, [5000, 0], [6000, 0]),
    ]) {
      expect(trees[0].secondsToExit[lost.id]).toBe(Infinity);
      expect(trees[0].nextLink[lost.id]).toBe(-1);
      expect(fastestRouteTree(trees, lost.id)).toBeUndefined();
    }
  });
});

describe('fastestRouteTree', () => {
  it('sends each side of the city to its own exit', () => {
    const network = compileRoadNetwork(
      graphOf(
        { through: [WEST, MIDDLE], highwayType: 'primary' },
        { through: [MIDDLE, EAST], highwayType: 'secondary' },
        { through: [MIDDLE, SOUTH], highwayType: 'residential' },
      ),
    );
    const trees = buildRouteTrees(network, findCityExits(network));
    const exitFrom = (link: number): number | undefined =>
      fastestRouteTree(trees, link)?.exit.link;

    const west = linkBetween(network, MIDDLE, WEST);
    const east = linkBetween(network, MIDDLE, EAST);
    expect(exitFrom(west.id)).toBe(west.id);
    expect(exitFrom(east.id)).toBe(east.id);
    // As far either way, but the primary road to the west is faster.
    expect(exitFrom(linkBetween(network, SOUTH, MIDDLE).id)).toBe(west.id);
  });
});

describe('the bundled city', () => {
  const { graph } = JSON.parse(
    readSource('store/world/Ashkelon_city.world'),
  ) as {
    graph: GraphInfo;
  };
  const network = compileRoadNetwork(Graph.load(graph));
  const trees = buildRouteTrees(network, findCityExits(network));

  it('is compiled to a few thousand links', () => {
    expect(graph.segments.length).toBeGreaterThan(19_000);
    expect(network.links.length).toBeGreaterThan(5_000);
    expect(network.links.length).toBeLessThan(8_000);
  });

  it('has 9 exits', () => {
    expect(trees).toHaveLength(9);
  });

  it('can be left from almost every road, without a loop on the way', () => {
    let stuck = 0;
    for (const { id } of network.links) {
      const tree = fastestRouteTree(trees, id);
      if (!tree) {
        stuck++;
        continue;
      }
      expect(follow(tree, id).at(-1)).toBe(tree.exit.link);
    }
    expect(stuck / network.links.length).toBeLessThan(0.01);
  });
});
