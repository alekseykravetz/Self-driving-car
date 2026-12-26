import { describe, expect, it } from 'vitest';
import type { RoadLink } from '../../../../ts/world/traffic/roadNetwork.js';
import {
  compileRoadNetwork,
  laneOffset,
  rightOf,
} from '../../../../ts/world/traffic/roadNetwork.js';
import { laneGuidesForSegment } from '../../../../ts/world/generation/worldGenerator.js';
import type { Vertex } from '../../simulation/flow/flowTestGraph.js';
import { graphOf, linkBetween } from '../../simulation/flow/flowTestGraph.js';

const WEST: Vertex = [0, 0];
const MIDDLE: Vertex = [700, 0];
const EAST: Vertex = [1400, 0];
const SOUTH: Vertex = [700, 700];

function laneOffsets(link: RoadLink): number[] {
  return Array.from({ length: link.lanes }, (_, lane) =>
    laneOffset(link, lane),
  );
}

describe('compileRoadNetwork: links', () => {
  it('joins the segments of a bent road into one link per direction', () => {
    const network = compileRoadNetwork(
      graphOf({ through: [WEST, [300, 400], [600, 0]] }),
    );
    expect(network.nodes).toHaveLength(2);
    expect(network.links).toHaveLength(2);

    const there = linkBetween(network, WEST, [600, 0]);
    const back = linkBetween(network, [600, 0], WEST);
    expect(there.length).toBe(1000);
    expect(there.points.map((p) => [p.x, p.y])).toEqual([
      [0, 0],
      [300, 400],
      [600, 0],
    ]);
    expect(back.points).toEqual([...there.points].reverse());
    expect(back.segments).toEqual([...there.segments].reverse());
    expect(there.opposite).toBe(back.id);
    expect(back.opposite).toBe(there.id);
  });

  it('joins a two-way road whose pieces were drawn in opposite directions', () => {
    const network = compileRoadNetwork(
      graphOf({ through: [WEST, MIDDLE] }, { through: [EAST, MIDDLE] }),
    );
    expect(network.links).toHaveLength(2);
    expect(linkBetween(network, WEST, EAST).length).toBe(1400);
  });

  it('gives a one-way road a single link, in the drawn direction', () => {
    const network = compileRoadNetwork(
      graphOf({ through: [EAST, MIDDLE, WEST], oneWay: true }),
    );
    expect(network.links).toHaveLength(1);
    const link = linkBetween(network, EAST, WEST);
    expect(link.opposite).toBe(-1);
    expect(link.points[0].x).toBe(1400);
  });

  it('never drives a one-way road backwards when it is entered mid-chain', () => {
    // The first segment in the file touches no node at its start.
    const network = compileRoadNetwork(
      graphOf(
        { through: [MIDDLE, EAST], oneWay: true },
        { through: [WEST, MIDDLE], oneWay: true },
      ),
    );
    expect(network.links).toHaveLength(1);
    expect(linkBetween(network, WEST, EAST).length).toBe(1400);
  });

  it('starts a new link where the lanes or the speed change', () => {
    const network = compileRoadNetwork(
      graphOf(
        { through: [WEST, MIDDLE], oneWay: true, lanes: 2, maxSpeed: 50 },
        { through: [MIDDLE, EAST], oneWay: true, lanes: 1, maxSpeed: 50 },
        { through: [EAST, [2100, 0]], oneWay: true, lanes: 1, maxSpeed: 90 },
      ),
    );
    expect(network.links.map((link) => [link.lanes, link.speedKmh])).toEqual([
      [2, 50],
      [1, 50],
      [1, 90],
    ]);
    expect(network.links[0].nextLinks).toEqual([1]);
    expect(network.links[1].previousLinks).toEqual([0]);
  });

  it('keeps a closed ring that no other road touches', () => {
    const network = compileRoadNetwork(
      graphOf({ through: [WEST, MIDDLE, SOUTH, WEST], oneWay: true }),
    );
    expect(network.links).toHaveLength(1);
    expect(network.links[0].from).toBe(network.links[0].to);
    expect(network.links[0].nextLinks).toEqual([0]);
  });

  it('ignores what no car drives on, so it makes no junction either', () => {
    const network = compileRoadNetwork(
      graphOf(
        { through: [WEST, MIDDLE, EAST] },
        { through: [MIDDLE, SOUTH], highwayType: 'platform' },
      ),
    );
    expect(network.links).toHaveLength(2);
    expect(network.nodes).toHaveLength(2);
  });

  it('compiles an empty graph', () => {
    expect(compileRoadNetwork(graphOf())).toEqual({ nodes: [], links: [] });
  });
});

describe('compileRoadNetwork: speed', () => {
  const speedOf = (road: object): number =>
    compileRoadNetwork(graphOf({ through: [WEST, MIDDLE], ...road })).links[0]
      .speedKmh;

  it('takes the posted limit, else the default of the road type', () => {
    expect(speedOf({ highwayType: 'trunk', maxSpeed: 70 })).toBe(70);
    expect(speedOf({ highwayType: 'trunk' })).toBe(90);
    expect(speedOf({ highwayType: 'living_street' })).toBe(20);
    expect(speedOf({})).toBe(50);
  });

  it('is slow in a roundabout and on a lane shared by both directions', () => {
    expect(speedOf({ oneWay: true, roundabout: true, maxSpeed: 50 })).toBe(30);
    expect(speedOf({ lanes: 1, maxSpeed: 50 })).toBe(20);
    expect(speedOf({ oneWay: true, lanes: 1, maxSpeed: 50 })).toBe(50);
  });

  it('gives the free-flow time in seconds', () => {
    // 700 px = 50 m; 36 km/h = 10 m/s.
    const network = compileRoadNetwork(
      graphOf({ through: [WEST, MIDDLE], maxSpeed: 36 }),
    );
    expect(network.links[0].travelSeconds).toBeCloseTo(5);
  });
});

describe('compileRoadNetwork: lanes', () => {
  /** Lane centres right of the centreline, for each direction. */
  const lanesOf = (
    lanes: number | undefined,
    oneWay: boolean,
  ): { forward: number[]; backward?: number[] } => {
    const { links } = compileRoadNetwork(
      graphOf({ through: [WEST, MIDDLE], oneWay, lanes }),
    );
    const forward = laneOffsets(links[0]);
    return links.length === 1
      ? { forward }
      : { forward, backward: laneOffsets(links[1]) };
  };

  it('one-way: every lane goes the same way, centred on the road', () => {
    expect(lanesOf(undefined, true)).toEqual({ forward: [0] });
    expect(lanesOf(1, true)).toEqual({ forward: [0] });
    expect(lanesOf(2, true)).toEqual({ forward: [-25, 25] });
    expect(lanesOf(3, true)).toEqual({ forward: [-50, 0, 50] });
    expect(lanesOf(4, true)).toEqual({ forward: [-75, -25, 25, 75] });
  });

  it('two-way: each direction owns the lanes on its own right', () => {
    expect(lanesOf(undefined, false)).toEqual({
      forward: [25],
      backward: [25],
    });
    expect(lanesOf(2, false)).toEqual({ forward: [25], backward: [25] });
    expect(lanesOf(4, false)).toEqual({
      forward: [25, 75],
      backward: [25, 75],
    });
  });

  it('two-way with one lane: both directions share it', () => {
    expect(lanesOf(1, false)).toEqual({ forward: [0], backward: [0] });
  });

  it('two-way with three lanes: the odd one goes to the drawn direction', () => {
    expect(lanesOf(3, false)).toEqual({ forward: [0, 50], backward: [50] });
  });

  it('starts a new link where the odd lane changes direction', () => {
    const network = compileRoadNetwork(
      graphOf(
        { through: [WEST, MIDDLE], lanes: 3 },
        { through: [EAST, MIDDLE], lanes: 3 },
      ),
    );
    expect(linkBetween(network, WEST, MIDDLE).lanes).toBe(2);
    expect(linkBetween(network, MIDDLE, EAST).lanes).toBe(1);
  });

  it('the right of travel is south when driving east', () => {
    expect(rightOf({ x: 1, y: 0 }).y).toBe(1);
    expect(rightOf({ x: 0, y: 1 }).x).toBe(-1);
  });

  it.each([2, 3, 4])('matches the %i lanes the world paints', (lanes) => {
    const graph = graphOf({ through: [WEST, [300, 400]], lanes });
    const guides = laneGuidesForSegment(graph.segments[0]);
    const { links } = compileRoadNetwork(graph);
    const all = links.flatMap((link) =>
      Array.from({ length: link.lanes }, (_, lane) => ({ link, lane })),
    );
    expect(all).toHaveLength(guides.length);
    for (const { link, lane } of all) {
      const [start, end] = link.points;
      const right = rightOf({
        x: (end.x - start.x) / link.length,
        y: (end.y - start.y) / link.length,
      });
      const offset = laneOffset(link, lane);
      const laneStart = {
        x: start.x + right.x * offset,
        y: start.y + right.y * offset,
      };
      // The guide that STARTS here runs the same way along the same lane.
      const guide = guides.find(
        ({ p1 }) => Math.hypot(p1.x - laneStart.x, p1.y - laneStart.y) < 1e-6,
      );
      expect(guide).toBeDefined();
    }
  });
});

describe('compileRoadNetwork: turns', () => {
  it('at a junction offers every other road, but not the way back', () => {
    const network = compileRoadNetwork(
      graphOf({ through: [WEST, MIDDLE, EAST] }, { through: [MIDDLE, SOUTH] }),
    );
    expect(network.nodes).toHaveLength(4);
    expect(network.links).toHaveLength(6);
    const arriving = linkBetween(network, WEST, MIDDLE);
    expect(arriving.nextLinks).toEqual([
      linkBetween(network, MIDDLE, EAST).id,
      linkBetween(network, MIDDLE, SOUTH).id,
    ]);
  });

  it('never turns into a one-way road against its direction', () => {
    const network = compileRoadNetwork(
      graphOf(
        { through: [WEST, MIDDLE, EAST] },
        { through: [SOUTH, MIDDLE], oneWay: true },
      ),
    );
    expect(linkBetween(network, WEST, MIDDLE).nextLinks).toEqual([
      linkBetween(network, MIDDLE, EAST).id,
    ]);
  });

  it('turns back at a dead end', () => {
    const network = compileRoadNetwork(graphOf({ through: [WEST, EAST] }));
    const there = linkBetween(network, WEST, EAST);
    expect(there.nextLinks).toEqual([there.opposite]);
  });

  it('does not swing into the other carriageway of a divided road', () => {
    // The two carriageways meet where the road stops being divided.
    const network = compileRoadNetwork(
      graphOf(
        { through: [WEST, MIDDLE], oneWay: true },
        { through: [MIDDLE, [0, 60]], oneWay: true },
        { through: [MIDDLE, EAST] },
      ),
    );
    expect(linkBetween(network, WEST, MIDDLE).nextLinks).toEqual([
      linkBetween(network, MIDDLE, EAST).id,
    ]);
    // Coming from the undivided part, that carriageway is simply straight on.
    expect(linkBetween(network, EAST, MIDDLE).nextLinks).toEqual([
      linkBetween(network, MIDDLE, [0, 60]).id,
    ]);
  });

  it('goes round a roundabout one way only', () => {
    const [north, west, south, east]: Vertex[] = [
      [0, -200],
      [-200, 0],
      [0, 200],
      [200, 0],
    ];
    const network = compileRoadNetwork(
      graphOf(
        {
          // Counter-clockwise on screen, as in right-hand traffic.
          through: [north, west, south, east, north],
          oneWay: true,
          roundabout: true,
          lanes: 1,
        },
        { through: [north, [0, -900]] },
        { through: [west, [-900, 0]] },
        { through: [south, [0, 900]] },
        { through: [east, [900, 0]] },
      ),
    );
    const ring = network.links.filter((link) => link.roundabout);
    expect(ring).toHaveLength(4);
    expect(ring.every((link) => link.opposite === -1)).toBe(true);
    // An arriving car can only join the ring in its direction.
    expect(linkBetween(network, [0, 900], south).nextLinks).toEqual([
      linkBetween(network, south, east).id,
    ]);
    // On the ring: leave, or go on.
    expect([...linkBetween(network, south, east).nextLinks].sort()).toEqual(
      [
        linkBetween(network, east, north).id,
        linkBetween(network, east, [900, 0]).id,
      ].sort(),
    );
  });
});
