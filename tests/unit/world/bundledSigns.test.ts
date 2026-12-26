import { describe, expect, it } from 'vitest';
import { readSource } from '../../../scripts/sources.mjs';
import { setupImageMock } from '../../helpers/setupImageMock.js';

setupImageMock();

import { Point } from '../../../ts/math/primitives/point.js';
import type { Segment } from '../../../ts/math/primitives/segment.js';
import { dot } from '../../../ts/math/utils.js';
import { laneGuidesForSegment } from '../../../ts/world/generation/worldGenerator.js';
import type { Light } from '../../../ts/world/markings/light.js';
import { expandDirectionalMarking } from '../../../ts/world/osmDirectionalMarkings.js';
import { World } from '../../../ts/world/world.js';

/**
 * The signs of an imported city, as a driver meets them. They took long to get
 * right: whatever changes in lanes, imports or loading must keep them so.
 */
describe('the signs of an imported map', () => {
  const world = World.load(
    JSON.parse(readSource('store/world/Ashkelon_part.world')),
  );

  /** Distance to the nearest lane that runs the given way. */
  const toOwnLane = (
    lanes: readonly Segment[],
    center: Point,
    direction: Point,
  ): number =>
    Math.min(
      ...lanes
        .filter((lane) => dot(lane.directionVector(), direction) > 0.7)
        .map((lane) => lane.distanceToPoint(center)),
    );

  it('"stop" and "give way" stand on a lane that runs their way', () => {
    const signs = world.markings.filter(({ type }) =>
      ['stop', 'yield'].includes(type),
    );
    expect(signs.length).toBeGreaterThan(0);
    for (const { center, directionVector } of signs)
      expect(toOwnLane(world.laneGuides, center, directionVector)).toBeLessThan(
        1,
      );
  });

  it('every light stops a road, and turns green, yellow and red', () => {
    const lights = world.markings.filter((m): m is Light => m.type === 'light');
    const seen = lights.map(() => new Set<string>());
    for (let step = 0; step < 60 * 120; step++) {
      world.update();
      lights.forEach((light, i) => seen[i].add(light.state));
    }
    expect(lights.length).toBeGreaterThan(0);
    for (const states of seen)
      expect([...states].sort()).toEqual(['green', 'red', 'yellow']);
  });

  it('a new import puts a sign at the end of any road on lanes that run its way', () => {
    let placed = 0;
    for (const segment of world.graph.segments) {
      const direction = segment.directionVector();
      const back = new Point(-direction.x, -direction.y);
      const ends: [Point, Point][] = [[segment.p2, direction]];
      if (!segment.oneWay) ends.push([segment.p1, back]);
      // A road with one lane for both ways has no side to stand on.
      if (!segment.oneWay && segment.lanes === 1) continue;
      for (const [node, way] of ends) {
        const signs = expandDirectionalMarking(node, way, world.graph, 0, [
          segment,
        ]);
        for (const sign of signs) {
          expect(sign.directionVector).toBe(way);
          const lanes = laneGuidesForSegment(segment);
          expect(toOwnLane(lanes, sign.center, way)).toBeLessThan(1);
          placed++;
        }
      }
    }
    expect(placed).toBeGreaterThan(1000);
  });
});
