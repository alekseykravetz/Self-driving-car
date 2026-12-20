/**
 * A `Car` no longer owns a renderer (roadmap item 39, finding E3), so building
 * one needs no `Image`: this file runs in plain Node and installs no mock.
 * Drawing goes through the shared `drawCar`, which creates its renderer — and
 * the image — on first use.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Car } from '../../../ts/car/car.js';
import { CarRenderer, drawCar } from '../../../ts/car/rendering/carRenderer.js';
import { mockCanvas2D } from '../../helpers/mockCanvas2D.js';

describe('a Car without an Image', () => {
  afterEach(() => vi.restoreAllMocks());

  it('there is no Image here (test precondition)', () => {
    expect(typeof globalThis.Image).toBe('undefined');
  });

  it('is built, updated and turned into draw data', () => {
    const car = new Car({ x: 10, y: 20, controlType: 'AI' });
    car.update([], [], []);

    const data = car.toDrawData();
    expect(data.x).toBe(car.x);
    expect(data.y).toBe(car.y);
    expect(data.polygon).toHaveLength(4);
    expect(data.sensor).toBeDefined();
  });

  it('has no draw method and no renderer of its own', () => {
    const car = new Car({ x: 0, y: 0, controlType: 'DUMMY' });
    expect('draw' in car).toBe(false);
    expect('renderer' in car).toBe(false);
  });

  it('drawCar draws every car with one shared renderer', () => {
    const draw = vi
      .spyOn(CarRenderer.prototype, 'draw')
      .mockImplementation(() => {});
    const { ctx } = mockCanvas2D();
    const first = new Car({ x: 0, y: 0, controlType: 'DUMMY' }).toDrawData();
    const second = new Car({ x: 50, y: 0, controlType: 'AI' }).toDrawData();

    // The renderer's constructor is what needs an Image.
    vi.stubGlobal(
      'Image',
      class {
        src = '';
      },
    );
    drawCar(ctx, first, { showMask: false });
    drawCar(ctx, second);
    vi.unstubAllGlobals();

    expect(draw).toHaveBeenCalledTimes(2);
    expect(draw.mock.calls[0]).toEqual([ctx, first, { showMask: false }]);
    expect(draw.mock.calls[1]).toEqual([ctx, second, {}]);
    expect(draw.mock.contexts[0]).toBeInstanceOf(CarRenderer);
    expect(draw.mock.contexts[1]).toBe(draw.mock.contexts[0]);
  });
});
