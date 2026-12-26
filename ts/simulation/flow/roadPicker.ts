import type { Point } from '../../math/primitives/point.js';
import type { XY } from '../../math/serialization.js';
import { StaticIndex } from '../../math/staticIndex.js';
import type { RoadNetwork } from '../../world/traffic/roadNetwork.js';

/** Finds the road under a click. */
export class RoadPicker {
  #index: StaticIndex<{ link: number; a: Point; b: Point }>;

  constructor(network: RoadNetwork) {
    // One entry per road: its other direction runs along the same line.
    const roads = network.links.filter(
      ({ id, opposite }) => opposite < 0 || id < opposite,
    );
    this.#index = new StaticIndex(
      roads.flatMap(({ id, points }) =>
        points.slice(1).map((b, i) => ({ link: id, a: points[i], b })),
      ),
      ({ a, b }, out) => {
        out.minX = Math.min(a.x, b.x);
        out.minY = Math.min(a.y, b.y);
        out.maxX = Math.max(a.x, b.x);
        out.maxY = Math.max(a.y, b.y);
      },
    );
  }

  /**
   * The nearest road, as the lower id of its two links.
   * @param reach - World pixels around the point to look in.
   */
  roadAt(point: XY, reach: number): number | undefined {
    let nearest: number | undefined;
    let nearestDistance = reach;
    for (const { link, a, b } of this.#index.queryNear(
      point.x,
      point.y,
      reach,
    )) {
      const distance = distanceToLine(point, a, b);
      if (distance > nearestDistance) continue;
      nearest = link;
      nearestDistance = distance;
    }
    return nearest;
  }
}

function distanceToLine(p: XY, a: XY, b: XY): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const squared = dx * dx + dy * dy;
  const along = squared ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / squared : 0;
  const share = Math.min(1, Math.max(0, along));
  return Math.hypot(p.x - a.x - share * dx, p.y - a.y - share * dy);
}
