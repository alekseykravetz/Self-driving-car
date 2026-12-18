/**
 * Pure simulator-car renderer tests.
 *
 * Drives `drawSimulatorCars(ctx, plan)` with hand-built plain draw data (no
 * `Car`) and records every `CarRenderer.draw` call together with the canvas
 * alpha at that moment. The visual suite masks canvases, so this is what pins
 * the layer order, the back-to-front pool walk and the culling rules.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { setupImageMock } from '../../../../helpers/setupImageMock.js';

setupImageMock();

import {
  CarRenderer,
  type CarDrawData,
  type CarDrawOptions,
} from '../../../../../ts/car/rendering/carRenderer.js';
import {
  drawSimulatorCars,
  type SimulatorCarDrawPlan,
} from '../../../../../ts/simulator/training/rendering/simulatorCars.js';

interface Drawn {
  name: string;
  options: CarDrawOptions;
  alpha: number;
}

let drawn: Drawn[];
let ctx: CanvasRenderingContext2D;

beforeEach(() => {
  drawn = [];
  ctx = { globalAlpha: 1 } as CanvasRenderingContext2D;
  vi.spyOn(CarRenderer.prototype, 'draw').mockImplementation(
    (c: CanvasRenderingContext2D, data: CarDrawData, options = {}) => {
      drawn.push({ name: data.name ?? '?', options, alpha: c.globalAlpha });
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

function data(name: string, x = 0, y = 0): CarDrawData {
  return {
    polygon: [],
    damaged: false,
    color: 'blue',
    name,
    x,
    y,
    angle: 0,
    width: 30,
    height: 50,
  };
}

function plan(overrides: Partial<SimulatorCarDrawPlan>): SimulatorCarDrawPlan {
  return {
    regular: [],
    previousPool: [],
    currentPool: [],
    viewportTop: -100,
    viewportBottom: 100,
    viewportLeft: -100,
    viewportRight: 100,
    drawMasks: true,
    poolColor: 'gold',
    previousPoolColor: 'deepskyblue',
    ...overrides,
  };
}

const names = (): string[] => drawn.map((d) => d.name);

describe('drawSimulatorCars (pure renderer)', () => {
  it('draws regular → previous pool → current pool → KEYS', () => {
    drawSimulatorCars(
      ctx,
      plan({
        regular: [{ data: data('regular') }],
        previousPool: [{ data: data('prev') }],
        currentPool: [{ data: data('pool') }],
        keys: { data: data('keys') },
      }),
    );

    expect(names()).toEqual(['regular', 'prev', 'pool', 'keys']);
  });

  it('walks both pools back-to-front so rank #1 is painted last', () => {
    drawSimulatorCars(
      ctx,
      plan({
        previousPool: [{ data: data('prev1') }, { data: data('prev2') }],
        currentPool: [
          { data: data('pool1') },
          { data: data('pool2') },
          { data: data('pool3') },
        ],
      }),
    );

    expect(names()).toEqual(['prev2', 'prev1', 'pool3', 'pool2', 'pool1']);
  });

  it('draws regular cars at 0.2 alpha and everything else opaque', () => {
    drawSimulatorCars(
      ctx,
      plan({
        regular: [{ data: data('regular') }],
        previousPool: [{ data: data('prev') }],
        currentPool: [{ data: data('pool') }],
        keys: { data: data('keys') },
      }),
    );

    expect(drawn.map((d) => d.alpha)).toEqual([0.2, 1, 1, 1]);
    expect(ctx.globalAlpha).toBe(1);
  });

  it('restores alpha to 1 even when nothing is drawn', () => {
    ctx.globalAlpha = 0.7;

    drawSimulatorCars(ctx, plan({}));

    expect(drawn).toEqual([]);
    expect(ctx.globalAlpha).toBe(1);
  });

  it('passes each layer its draw options', () => {
    drawSimulatorCars(
      ctx,
      plan({
        drawMasks: false,
        poolColor: 'red',
        previousPoolColor: 'green',
        regular: [{ data: data('regular') }],
        previousPool: [{ data: data('prev') }],
        currentPool: [
          { data: data('pool1'), showSensor: true },
          { data: data('pool2'), showSensor: false },
        ],
        keys: { data: data('keys'), showSensor: true },
      }),
    );

    const byName = Object.fromEntries(drawn.map((d) => [d.name, d.options]));
    expect(byName.regular).toEqual({ showMask: false });
    expect(byName.prev).toEqual({
      showMask: true,
      showName: true,
      colorOverride: 'green',
    });
    expect(byName.pool1).toEqual({
      showSensor: true,
      showMask: true,
      showName: true,
      colorOverride: 'red',
    });
    expect(byName.pool2).toEqual({
      showSensor: false,
      showMask: true,
      showName: true,
      colorOverride: 'red',
    });
    expect(byName.keys).toEqual({ showMask: false, showSensor: true });
  });

  describe('culling', () => {
    it('culls regular cars on all four sides (exclusive bounds)', () => {
      drawSimulatorCars(
        ctx,
        plan({
          regular: [
            { data: data('inside', 0, 0) },
            { data: data('above', 0, -101) },
            { data: data('below', 0, 101) },
            { data: data('left', -101, 0) },
            { data: data('right', 101, 0) },
            { data: data('on-top-edge', 0, -100) },
            { data: data('on-right-edge', 100, 0) },
          ],
        }),
      );

      expect(names()).toEqual(['inside']);
    });

    it('culls pool and KEYS cars vertically only', () => {
      const offSide = (n: string) => ({ data: data(n, 5000, 0) });
      const offTop = (n: string) => ({ data: data(n, 0, -5000) });

      drawSimulatorCars(
        ctx,
        plan({
          previousPool: [offSide('prev-side'), offTop('prev-top')],
          currentPool: [offSide('pool-side'), offTop('pool-top')],
          keys: offSide('keys-side'),
        }),
      );

      expect(names()).toEqual(['prev-side', 'pool-side', 'keys-side']);
    });

    it('skips a KEYS car outside the vertical bounds', () => {
      drawSimulatorCars(ctx, plan({ keys: { data: data('keys', 0, 500) } }));

      expect(drawn).toEqual([]);
    });

    it('draws everything with unbounded horizontal limits', () => {
      drawSimulatorCars(
        ctx,
        plan({
          viewportLeft: -Infinity,
          viewportRight: Infinity,
          regular: [{ data: data('far', 1e9, 0) }],
        }),
      );

      expect(names()).toEqual(['far']);
    });
  });
});
