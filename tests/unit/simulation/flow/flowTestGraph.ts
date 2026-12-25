import { Graph } from '../../../../ts/math/graph/graph.js';
import { Point } from '../../../../ts/math/primitives/point.js';
import type { SegmentRoadMetadata } from '../../../../ts/math/primitives/segment.js';
import { Segment } from '../../../../ts/math/primitives/segment.js';
import type {
  RoadLink,
  RoadNetwork,
} from '../../../../ts/simulation/flow/roadNetwork.js';

export type Vertex = readonly [x: number, y: number];

/** A vertex in metres (14 px each). */
export function metres(x: number, y: number): Vertex {
  return [x * 14, y * 14];
}

/** A road drawn through the given vertices, in the drawn direction. */
export interface TestRoad extends SegmentRoadMetadata {
  through: readonly Vertex[];
  oneWay?: boolean;
}

/** A graph whose roads share a `Point` wherever they share a vertex. */
export function graphOf(...roads: TestRoad[]): Graph {
  const points = new Map<string, Point>();
  const pointAt = ([x, y]: Vertex): Point => {
    const key = `${x},${y}`;
    const point = points.get(key) ?? new Point(x, y);
    points.set(key, point);
    return point;
  };
  const segments = roads.flatMap(({ through, oneWay, ...metadata }) =>
    through
      .slice(1)
      .map(
        (vertex, i) =>
          new Segment(
            pointAt(through[i]),
            pointAt(vertex),
            oneWay,
            false,
            metadata,
          ),
      ),
  );
  return new Graph([...points.values()], segments);
}

/** The only link that starts at one place and ends at another. */
export function linkBetween(
  network: RoadNetwork,
  from: Vertex,
  to: Vertex,
): RoadLink {
  const isAt = (node: number, [x, y]: Vertex): boolean =>
    network.nodes[node].point.x === x && network.nodes[node].point.y === y;
  const found = network.links.filter(
    (link) => isAt(link.from, from) && isAt(link.to, to),
  );
  if (found.length !== 1) {
    throw new Error(`${found.length} links run from ${from} to ${to}`);
  }
  return found[0];
}
