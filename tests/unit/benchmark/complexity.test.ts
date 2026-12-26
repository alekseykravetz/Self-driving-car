/**
 * Complexity guards for the routines that run on every imported OSM map.
 *
 * Each of these was once O(n²) and froze the tab on a city-sized import; each
 * was fixed with a hash/grid index (see AGENTS.md "perf" bullets). Timing
 * tests are flaky, so these count OPERATIONS instead: run the routine on a
 * road grid of n segments and again on ~4n, and assert the number of pairwise
 * primitive calls grew roughly linearly. A reintroduced all-pairs scan makes
 * the count grow ~16× and fails here.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Graph } from '../../../ts/math/graph/graph.js';
import { Envelope } from '../../../ts/math/primitives/envelope.js';
import { Point } from '../../../ts/math/primitives/point.js';
import { Polygon } from '../../../ts/math/primitives/polygon.js';
import { Segment } from '../../../ts/math/primitives/segment.js';
import { unionGen } from '../../../ts/world/generation/chunkedUnion.js';
import { drainGenerator } from '../../../ts/world/generation/generationProgress.js';
import { computeOneWayArrowPlacements } from '../../../ts/world/oneWayArrows.js';
import {
  computeRoadShieldPlacements,
  computeSpeedSignPlacements,
  computeStreetLabelPlacements,
} from '../../../ts/world/roadSignage.js';
import {
  buildConnectedComponents,
  orderSegmentWalk,
} from '../../../ts/world/streetWalk.js';
import { Light } from '../../../ts/world/markings/light.js';
import { TrafficLights } from '../../../ts/world/traffic/trafficLights.js';
import { World } from '../../../ts/world/world.js';
import { Camera } from '../../../ts/camera/camera.js';
import { mockCanvas2D } from '../../helpers/mockCanvas2D.js';

const SMALL = 8; // 8×8 grid: 64 points, 112 segments
const LARGE = 16; // 16×16 grid: 256 points, 480 segments (~4.3× the segments)
const SIZE_RATIO = segmentCount(LARGE) / segmentCount(SMALL);
/** Linear growth is SIZE_RATIO (~4.3); quadratic is its square (~18). */
const MAX_GROWTH = SIZE_RATIO * 2;

function segmentCount(k: number): number {
  return 2 * k * (k - 1);
}

/**
 * A k×k road grid, 400 px apart. Rows are named one-way streets with a speed
 * limit that alternates per row; columns carry a route ref — so every signage
 * routine has real work to do.
 */
function makeGrid(k: number): Graph {
  const points: Point[] = [];
  for (let row = 0; row < k; row++) {
    for (let col = 0; col < k; col++) {
      points.push(new Point(col * 400, row * 400));
    }
  }
  const at = (row: number, col: number): Point => points[row * k + col];
  const segments: Segment[] = [];
  for (let row = 0; row < k; row++) {
    for (let col = 0; col < k; col++) {
      if (col + 1 < k) {
        segments.push(
          new Segment(at(row, col), at(row, col + 1), true, false, {
            name: `Row ${row}`,
            maxSpeed: row % 2 === 0 ? 30 : 50,
            highwayType: 'residential',
          }),
        );
      }
      if (row + 1 < k) {
        segments.push(
          new Segment(at(row, col), at(row + 1, col), false, false, {
            name: `Col ${col}`,
            ref: `${col}`,
            maxSpeed: 50,
            highwayType: 'primary',
          }),
        );
      }
    }
  }
  return new Graph(points, segments);
}

/** Calls to the pairwise primitives an all-pairs scan would hammer. */
function countOps(run: () => void): number {
  const spies = [
    vi.spyOn(Point.prototype, 'equals'),
    vi.spyOn(Polygon.prototype, 'containsPoint'),
    vi.spyOn(Polygon.prototype, 'intersectsPolygon'),
    vi.spyOn(Polygon.prototype, 'distanceToPoint'),
    vi.spyOn(Polygon, 'break'),
  ];
  run();
  const total = spies.reduce((sum, spy) => sum + spy.mock.calls.length, 0);
  for (const spy of spies) spy.mockRestore();
  return total;
}

/** Operation growth from the small grid to the large one. */
function growth(routine: (graph: Graph) => void): {
  small: number;
  large: number;
  ratio: number;
} {
  const smallGraph = makeGrid(SMALL);
  const largeGraph = makeGrid(LARGE);
  const small = countOps(() => routine(smallGraph));
  const large = countOps(() => routine(largeGraph));
  // A routine that makes no pairwise calls at all is trivially linear.
  return { small, large, ratio: large / Math.max(small, 1) };
}

describe('complexity: per-import routines stay near-linear', () => {
  afterEach(() => vi.restoreAllMocks());

  it('the two grids differ by ~4× (test precondition)', () => {
    expect(SIZE_RATIO).toBeGreaterThan(4);
    expect(SIZE_RATIO).toBeLessThan(5);
  });

  it('Graph.load', () => {
    const { ratio } = growth((graph) => {
      Graph.load(JSON.parse(JSON.stringify(graph)) as Graph);
    });
    expect(ratio).toBeLessThanOrEqual(MAX_GROWTH);
  });

  it('Graph.hash', () => {
    const { ratio } = growth((graph) => void graph.hash());
    expect(ratio).toBeLessThanOrEqual(MAX_GROWTH);
  });

  it('streetWalk: buildConnectedComponents + orderSegmentWalk', () => {
    const { ratio } = growth((graph) => {
      for (const component of buildConnectedComponents(graph.segments)) {
        orderSegmentWalk(component);
      }
    });
    expect(ratio).toBeLessThanOrEqual(MAX_GROWTH);
  });

  it('streetWalk: orderSegmentWalk on one meshed component', () => {
    // A city's street grid is ONE component that the walk covers in thousands
    // of chains. Finding each chain's start by rescanning the unvisited
    // segments was quadratic (4 s on the bundled city world's first draw) and
    // invisible to `countOps`: the rescan is all map lookups.
    const lookups = (k: number): number => {
      const component = makeGrid(k).segments;
      const spy = vi.spyOn(Map.prototype, 'get');
      orderSegmentWalk(component);
      const calls = spy.mock.calls.length;
      spy.mockRestore();
      return calls;
    };
    const small = lookups(LARGE);
    const large = lookups(LARGE * 2);
    const sizeRatio = segmentCount(LARGE * 2) / segmentCount(LARGE);
    expect(small).toBeGreaterThan(0);
    // Linear is ~4.1×; the rescan measured ~7.8×.
    expect(large / small).toBeLessThanOrEqual(sizeRatio * 1.5);
  });

  it('TrafficLights: the roads and junctions of the lights', () => {
    const { ratio } = growth((graph) => {
      // One light, so the roads (left alone when there are none) are compiled.
      const light = new Light(new Point(0, 0), new Point(0, 1), 50);
      new TrafficLights(graph, [light]).sync(1);
    });
    expect(ratio).toBeLessThanOrEqual(MAX_GROWTH);
  });

  it('roadSignage: speed signs, street labels, road shields', () => {
    const { ratio } = growth((graph) => {
      computeSpeedSignPlacements(graph);
      computeStreetLabelPlacements(graph.segments);
      computeRoadShieldPlacements(graph);
    });
    expect(ratio).toBeLessThanOrEqual(MAX_GROWTH);
  });

  it('oneWayArrows: computeOneWayArrowPlacements', () => {
    const { ratio } = growth((graph) => {
      computeOneWayArrowPlacements(graph);
    });
    expect(ratio).toBeLessThanOrEqual(MAX_GROWTH);
  });

  it('unionGen (road envelope union)', () => {
    const { small, ratio } = growth((graph) => {
      const polygons = graph.segments.map(
        (segment) => new Envelope(segment, 100, 10).polygon,
      );
      drainGenerator(unionGen(polygons));
    });
    expect(small).toBeGreaterThan(0); // the counter really sees the work
    expect(ratio).toBeLessThanOrEqual(MAX_GROWTH);
  });

  it('Graph.getShortestPath', () => {
    const { ratio } = growth((graph) => {
      const last = graph.points[graph.points.length - 1];
      graph.getShortestPath(new Point(10, 10), new Point(last.x - 10, last.y));
    });
    expect(ratio).toBeLessThanOrEqual(MAX_GROWTH);
  });
});

/**
 * Per-FRAME routines must not grow with the world at all: the same view of a
 * world four times the size is the same work. They ask the world's static
 * index (`world.queryNear` / `queryVisible`) instead of scanning its lists.
 */
describe('complexity: per-frame routines do not grow with the world', () => {
  afterEach(() => vi.restoreAllMocks());

  /** Per-item primitives a world-wide scan calls once per item. */
  function countFrameOps(run: () => void): number {
    const spies = [
      vi.spyOn(Segment.prototype, 'distanceToPoint'),
      vi.spyOn(Polygon.prototype, 'intersectsPolygon'),
      vi.spyOn(Polygon.prototype, 'containsPoint'),
      vi.spyOn(Polygon.prototype, 'distanceToPoint'),
    ];
    run();
    const total = spies.reduce((sum, spy) => sum + spy.mock.calls.length, 0);
    for (const spy of spies) spy.mockRestore();
    return total;
  }

  it('Camera.render (3D view) looks only at what is near the camera', () => {
    const frameOps = (k: number): number => {
      const world = new World(makeGrid(k));
      const camera = new Camera({ x: 620, y: 580, angle: 0.4 }, 1000);
      const render = (): void => camera.render(mockCanvas2D().ctx, world, {});
      render(); // builds the index
      return countFrameOps(render);
    };

    const small = frameOps(SMALL);
    const large = frameOps(LARGE);

    expect(small).toBeGreaterThan(0); // the counter really sees the work
    expect(large).toBeLessThanOrEqual(small * 1.25);
  });
});
