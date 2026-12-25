import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockCanvas2D } from '../../../helpers/mockCanvas2D.js';
import { setupImageMock } from '../../../helpers/setupImageMock.js';

setupImageMock();

import { CarRenderer } from '../../../../ts/car/rendering/carRenderer.js';
import type { CarDrawData } from '../../../../ts/car/rendering/carRenderer.js';
import type { PlacedCar } from '../../../../ts/simulation/flow/carPlacement.js';
import { SPEED_BANDS } from '../../../../ts/simulation/flow/speedBands.js';
import { drawFlowCars } from '../../../../ts/simulator/rushHour/flowCarsRenderer.js';

const FREE = SPEED_BANDS.length - 1;
const CARS: PlacedCar[] = [
  { x: 100, y: 200, angle: 0, band: 0, lost: 1 },
  { x: 300, y: 200, angle: 1, band: FREE, lost: 0 },
  { x: 500, y: 200, angle: 2, band: FREE, lost: 0 },
];

describe('drawFlowCars', () => {
  let sprites: CarDrawData[];
  beforeEach(() => {
    sprites = [];
    vi.spyOn(CarRenderer.prototype, 'draw').mockImplementation((_ctx, data) => {
      sprites.push(data);
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it('draws the car sprite close by, in the colour of its speed', () => {
    drawFlowCars(mockCanvas2D().ctx, CARS, 1);
    expect(sprites.map(({ x, color }) => [x, color])).toEqual([
      [100, SPEED_BANDS[0].color],
      [300, SPEED_BANDS[FREE].color],
      [500, SPEED_BANDS[FREE].color],
    ]);
  });

  it('draws rectangles from far away, with one fill per colour', () => {
    const { ctx, calls } = mockCanvas2D();
    drawFlowCars(ctx, CARS, 30);
    expect(sprites).toEqual([]);
    const count = (method: string): number =>
      calls.filter((call) => call.method === method).length;
    expect(count('fill')).toBe(SPEED_BANDS.length);
    expect(count('moveTo')).toBe(CARS.length);
    expect(count('lineTo')).toBe(3 * CARS.length);
  });

  it('keeps a far car large enough to be seen', () => {
    const { ctx, calls } = mockCanvas2D();
    const zoom = 30;
    drawFlowCars(ctx, [CARS[0]], zoom);
    const corners = calls
      .filter(({ method }) => method === 'moveTo' || method === 'lineTo')
      .map(({ args }) => args as [number, number]);
    const extent = (axis: 0 | 1): number => {
      const values = corners.map((corner) => corner[axis]);
      return (Math.max(...values) - Math.min(...values)) / zoom;
    };
    // It points up: 4 px wide and 7 px long on the screen.
    expect(extent(0)).toBeCloseTo(4);
    expect(extent(1)).toBeCloseTo(7);
  });
});
