import { describe, expect, it } from 'vitest';
import { Graph } from '../../../ts/math/graph/graph.js';
import { Point } from '../../../ts/math/primitives/point.js';
import { Segment } from '../../../ts/math/primitives/segment.js';
import { MiniMap } from '../../../ts/mini-map/miniMap.js';
import { mockCanvas2D } from '../../helpers/mockCanvas2D.js';

/** A mini-map of `size` px showing `size / scaler` world px. */
function makeMiniMap(
  graph: Graph,
  size = 200,
  scaler = 0.1,
): { miniMap: MiniMap; roadStrokes: () => number } {
  const { ctx, calls } = mockCanvas2D();
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;
  const miniMap = new MiniMap(canvas, graph, size, scaler);
  return {
    miniMap,
    roadStrokes: () => calls.filter((c) => c.method === 'moveTo').length,
  };
}

describe('MiniMap.draw', () => {
  it('strokes only the roads inside its window', () => {
    // Window: 200 px at scale 0.1 → 2000 world px, ±1000 around the view point.
    const points = [
      new Point(0, 0),
      new Point(500, 0), // inside
      new Point(900, 900),
      new Point(1200, 1200), // crosses the corner
      new Point(5000, 0),
      new Point(6000, 0), // far to the right
      new Point(-3000, -5000),
      new Point(3000, -5000), // spans the window's width, far above it
      new Point(-4000, 200),
      new Point(4000, 200), // long road passing through
    ];
    const segments = [0, 2, 4, 6, 8].map(
      (i) => new Segment(points[i], points[i + 1]),
    );
    const { miniMap, roadStrokes } = makeMiniMap(new Graph(points, segments));

    miniMap.draw({
      viewPoint: new Point(0, 0),
      cars: [],
      showScaleIndicator: false,
    });

    expect(roadStrokes()).toBe(3);
  });

  it('follows the view point', () => {
    const points = [new Point(5000, 0), new Point(6000, 0)];
    const graph = new Graph(points, [new Segment(points[0], points[1])]);
    const { miniMap, roadStrokes } = makeMiniMap(graph);

    miniMap.draw({
      viewPoint: new Point(0, 0),
      cars: [],
      showScaleIndicator: false,
    });
    expect(roadStrokes()).toBe(0);

    miniMap.draw({
      viewPoint: new Point(5500, 100),
      cars: [],
      showScaleIndicator: false,
    });
    expect(roadStrokes()).toBe(1);
  });

  it('draws a road that touches the edge of the window', () => {
    const points = [new Point(1000, -50), new Point(2000, -50)];
    const graph = new Graph(points, [new Segment(points[0], points[1])]);
    const { miniMap, roadStrokes } = makeMiniMap(graph);

    miniMap.draw({
      viewPoint: new Point(0, 0),
      cars: [],
      showScaleIndicator: false,
    });

    expect(roadStrokes()).toBe(1);
  });
});

describe('MiniMap with a painter of its own for the roads', () => {
  it('leaves the roads to it, and tells it what is visible', () => {
    const points = [new Point(0, 0), new Point(500, 0)];
    const graph = new Graph(points, [new Segment(points[0], points[1])]);
    const { miniMap, roadStrokes } = makeMiniMap(graph);
    const seen: unknown[] = [];
    miniMap.draw({
      viewPoint: new Point(100, 0),
      cars: [],
      showScaleIndicator: false,
      drawRoads: (_ctx, { minX, maxX }, zoom) => seen.push(minX, maxX, zoom),
    });
    expect(roadStrokes()).toBe(0);
    // 200 px at scale 0.1, and 3 px more on each side for half a road.
    expect(seen).toEqual([-930, 1130, 10]);
  });
});
