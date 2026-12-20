import { describe, expect, it } from 'vitest';
import { getWorldStartInfo } from '../../../ts/world/startInfo.js';
import { Start } from '../../../ts/world/markings/start.js';
import { Stop } from '../../../ts/world/markings/stop.js';
import { Point } from '../../../ts/math/primitives/point.js';
import type { Marking } from '../../../ts/world/markings/marking.js';
import { setupImageMock } from '../../helpers/setupImageMock.js';

setupImageMock();

const worldWith = (markings: Marking[]) => ({ markings });

describe('getWorldStartInfo', () => {
  it('falls back to (100, 100) facing up when there is no world', () => {
    expect(getWorldStartInfo(null)).toEqual({ x: 100, y: 100, angle: 0 });
    expect(getWorldStartInfo(undefined)).toEqual({ x: 100, y: 100, angle: 0 });
  });

  it('falls back when the world has no Start marking', () => {
    const stop = new Stop(new Point(7, 8), new Point(1, 0), 50, 50);

    expect(getWorldStartInfo(worldWith([]))).toEqual({
      x: 100,
      y: 100,
      angle: 0,
    });
    expect(getWorldStartInfo(worldWith([stop]))).toEqual({
      x: 100,
      y: 100,
      angle: 0,
    });
  });

  it('starts at the Start marking, heading along its travel direction', () => {
    // Travel direction "up" on the canvas (negative y) is car angle 0.
    const up = new Start(new Point(300, 400), new Point(0, -1), 50, 50);
    const info = getWorldStartInfo(worldWith([up]));

    expect(info.x).toBe(300);
    expect(info.y).toBe(400);
    expect(info.angle).toBeCloseTo(0, 10);
  });

  it('turns the heading with the marking (right = -90° in car angles)', () => {
    const right = new Start(new Point(0, 0), new Point(1, 0), 50, 50);

    expect(getWorldStartInfo(worldWith([right])).angle).toBeCloseTo(
      -Math.PI / 2,
      10,
    );
  });

  it('uses the first Start marking when there are several', () => {
    const stop = new Stop(new Point(1, 1), new Point(1, 0), 50, 50);
    const first = new Start(new Point(10, 20), new Point(0, -1), 50, 50);
    const second = new Start(new Point(30, 40), new Point(0, -1), 50, 50);

    const info = getWorldStartInfo(worldWith([stop, first, second]));

    expect(info.x).toBe(10);
    expect(info.y).toBe(20);
  });
});
