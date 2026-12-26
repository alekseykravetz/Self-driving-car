import { describe, expect, it } from 'vitest';
import { setupImageMock } from '../../../helpers/setupImageMock.js';

setupImageMock();

import { Graph } from '../../../../ts/math/graph/graph.js';
import { Point } from '../../../../ts/math/primitives/point.js';
import { Segment } from '../../../../ts/math/primitives/segment.js';
import { Light } from '../../../../ts/world/markings/light.js';
import { Yield } from '../../../../ts/world/markings/yield.js';
import { World } from '../../../../ts/world/world.js';

/** A road along x with a light and a "give way" sign, as a saved world. */
function saved(oneWay: boolean, facing: number, version: number): World {
  const [a, b] = [new Point(0, 0), new Point(900, 0)];
  const world = new World(new Graph([a, b], [new Segment(a, b, oneWay)]));
  const direction = new Point(facing, 0);
  world.markings.push(
    new Light(new Point(400, 0), direction, 50),
    new Yield(new Point(500, 0), direction, 50, 50),
  );
  for (const marking of world.markings) marking.setAnchor(world.graph);
  return World.load({ ...JSON.parse(JSON.stringify(world)), version });
}

const facings = (world: World): number[] =>
  world.markings.map((marking) => Math.round(marking.directionVector.x));

describe('a saved light that faces against a one-way road', () => {
  it('is turned with the traffic, and nothing else is', () => {
    const world = saved(true, -1, 3);
    expect(facings(world)).toEqual([1, -1]);
    world.update();
    expect((world.markings[0] as Light).state).toBe('green');
  });

  it('stays turned after saving and loading again', () => {
    const again = World.load(JSON.parse(JSON.stringify(saved(true, -1, 3))));
    expect(facings(again)).toEqual([1, -1]);
  });

  it('is left alone when it faces the right way, or on a two-way road', () => {
    expect(facings(saved(true, 1, 3))).toEqual([1, 1]);
    expect(facings(saved(false, -1, 3))).toEqual([-1, -1]);
    expect(facings(saved(false, 1, 3))).toEqual([1, 1]);
  });
});
