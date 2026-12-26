import { beforeAll, describe, expect, it } from 'vitest';
import {
  BUNDLED_WORLDS,
  readBundledWorld,
} from '../../helpers/bundledWorlds.js';
import { setupImageMock } from '../../helpers/setupImageMock.js';
import { Graph } from '../../../ts/math/graph/graph.js';
import { Point } from '../../../ts/math/primitives/point.js';
import { StaticIndex } from '../../../ts/math/staticIndex.js';
import { dot } from '../../../ts/math/utils.js';
import { laneGuidesForSegment } from '../../../ts/world/generation/worldGenerator.js';
import { loadMarking } from '../../../ts/world/markings/markingLoader.js';

/**
 * Every imported city of the store: its "stop" and "give way" signs stand on a
 * lane and face the way that lane runs, whatever was wrong in OpenStreetMap.
 */
const cities = BUNDLED_WORLDS.filter((file) => file.endsWith('_city.world'));

interface Sign {
  type: string;
  center: { x: number; y: number };
  directionVector: { x: number; y: number };
}

// The one city older than `import:city`; worldSerialization.test.ts has it.
const imported = cities.filter((file) => file !== 'Ashkelon_city.world');

describe('the imported cities', () => {
  beforeAll(setupImageMock);

  it.each(imported)('%s: roads and markings are saved without loss', (file) => {
    const { graph, markings } = JSON.parse(readBundledWorld(file));
    const again = (value: unknown): unknown =>
      JSON.parse(JSON.stringify(value));
    expect(again(Graph.load(graph))).toEqual(graph);
    expect(again(markings.map(loadMarking))).toEqual(markings);
  });

  it.each(cities)('%s: every sign faces its own traffic', (file) => {
    const info = JSON.parse(readBundledWorld(file));
    const { segments } = Graph.load(info.graph);
    const lanes = segments.flatMap((segment) => {
      // One lane for both ways: a sign may face either of them.
      const isShared = !segment.oneWay && segment.lanes === 1;
      return laneGuidesForSegment(segment).map((lane) => ({ lane, isShared }));
    });
    const index = new StaticIndex(lanes, ({ lane: { p1, p2 } }, out) => {
      out.minX = Math.min(p1.x, p2.x);
      out.minY = Math.min(p1.y, p2.y);
      out.maxX = Math.max(p1.x, p2.x);
      out.maxY = Math.max(p1.y, p2.y);
    });
    const signs = (info.markings as Sign[]).filter(({ type }) =>
      ['stop', 'yield'].includes(type),
    );
    const wrong = signs.filter(({ center, directionVector }) => {
      const way = new Point(directionVector.x, directionVector.y);
      const place = new Point(center.x, center.y);
      return !index
        .queryNear(place.x, place.y, 5)
        .some(({ lane, isShared }) => {
          const along = dot(lane.directionVector(), way);
          return (
            (isShared ? Math.abs(along) : along) > 0.7 &&
            lane.distanceToPoint(place) < 5
          );
        });
    });
    expect(wrong).toEqual([]);
  });
});
