import { describe, it, expect } from 'vitest';
import { makeCar } from '../../../helpers/makeCar.js';
import {
  buildSimulatorCarDrawPlan,
  carCullBounds,
} from '../../../../ts/simulator/training/simulatorCarDrawPlan.js';
import { WORLD_CULL_MARGIN_PX } from '../../../../ts/world/worldViewCulling.js';
import type { Car } from '../../../../ts/car/car.js';

/** A car at a recognizable position; `type` is forced without KEYS listeners. */
function car(x: number, type: 'AI' | 'KEYS' = 'AI'): Car {
  const c = makeCar({ x, y: x * 10, controlType: 'AI' });
  c.type = type;
  return c;
}

const xs = (items: { data: { x: number } }[]): number[] =>
  items.map((i) => i.data.x);

describe('buildSimulatorCarDrawPlan', () => {
  describe('classification', () => {
    it('puts non-pool, non-KEYS cars in the regular layer in cars order', () => {
      const cars = [car(1), car(2), car(3)];

      const plan = buildSimulatorCarDrawPlan(cars, [], 0, 100, true);

      expect(xs(plan.regular)).toEqual([1, 2, 3]);
      expect(plan.previousPool).toEqual([]);
      expect(plan.currentPool).toEqual([]);
      expect(plan.keys).toBeUndefined();
    });

    it('moves pool and previous-pool members out of the regular layer', () => {
      const [a, b, c, d] = [car(1), car(2), car(3), car(4)];

      const plan = buildSimulatorCarDrawPlan(
        [a, b, c, d],
        [c],
        0,
        100,
        true,
        'gold',
        [b],
      );

      expect(xs(plan.regular)).toEqual([1, 4]);
      expect(xs(plan.previousPool)).toEqual([2]);
      expect(xs(plan.currentPool)).toEqual([3]);
    });

    it('gives the current pool precedence over the previous pool', () => {
      const [a, b, c] = [car(1), car(2), car(3)];

      const plan = buildSimulatorCarDrawPlan(
        [a, b, c],
        [b],
        0,
        100,
        true,
        'gold',
        [a, b, c],
      );

      expect(xs(plan.currentPool)).toEqual([2]);
      expect(xs(plan.previousPool)).toEqual([1, 3]);
      expect(plan.regular).toEqual([]);
    });

    it('keeps both pools best-first (source order)', () => {
      const pool = [car(7), car(5), car(9)];
      const prev = [car(4), car(8), car(6)];

      const plan = buildSimulatorCarDrawPlan(
        [...prev, ...pool],
        pool,
        0,
        100,
        true,
        'gold',
        prev,
      );

      expect(xs(plan.currentPool)).toEqual([7, 5, 9]);
      expect(xs(plan.previousPool)).toEqual([4, 8, 6]);
    });

    it('includes pool cars that are not in the cars array', () => {
      const stray = car(42);

      const plan = buildSimulatorCarDrawPlan(
        [car(1)],
        [],
        0,
        100,
        true,
        'gold',
        [stray],
      );

      expect(xs(plan.previousPool)).toEqual([42]);
    });
  });

  describe('KEYS car', () => {
    it('is drawn in its own layer and excluded from regular', () => {
      const keys = car(5, 'KEYS');

      const plan = buildSimulatorCarDrawPlan(
        [car(1), keys, car(2)],
        [],
        0,
        100,
        true,
      );

      expect(xs(plan.regular)).toEqual([1, 2]);
      expect(plan.keys?.data.x).toBe(5);
      expect(plan.keys?.showSensor).toBe(false);
    });

    it('uses the first KEYS car and forwards keysShowSensor', () => {
      const plan = buildSimulatorCarDrawPlan(
        [car(5, 'KEYS'), car(6, 'KEYS')],
        [],
        0,
        100,
        true,
        'gold',
        [],
        'deepskyblue',
        -Infinity,
        Infinity,
        true,
      );

      expect(plan.keys?.data.x).toBe(5);
      expect(plan.keys?.showSensor).toBe(true);
      expect(plan.regular).toEqual([]);
    });

    it('still gets its own layer when it is also a pool member', () => {
      const keys = car(5, 'KEYS');

      const plan = buildSimulatorCarDrawPlan([keys], [keys], 0, 100, true);

      expect(xs(plan.currentPool)).toEqual([5]);
      expect(plan.keys?.data).toBe(plan.currentPool[0].data);
    });
  });

  describe('sensor selection', () => {
    it('shows rays on pool rank #1 by default', () => {
      const pool = [car(1), car(2), car(3)];

      const plan = buildSimulatorCarDrawPlan(pool, pool, 0, 100, true);

      expect(plan.currentPool.map((i) => i.showSensor)).toEqual([
        true,
        false,
        false,
      ]);
    });

    it('shows rays only on the selected sensor car', () => {
      const pool = [car(1), car(2), car(3)];

      const plan = buildSimulatorCarDrawPlan(
        pool,
        pool,
        0,
        100,
        true,
        'gold',
        [],
        'deepskyblue',
        -Infinity,
        Infinity,
        false,
        pool[2],
      );

      expect(plan.currentPool.map((i) => i.showSensor)).toEqual([
        false,
        false,
        true,
      ]);
    });

    it('shows no pool rays when the sensor car is outside the pool', () => {
      const pool = [car(1), car(2)];
      const keys = car(9, 'KEYS');

      const plan = buildSimulatorCarDrawPlan(
        [...pool, keys],
        pool,
        0,
        100,
        true,
        'gold',
        [],
        'deepskyblue',
        -Infinity,
        Infinity,
        true,
        keys,
      );

      expect(plan.currentPool.map((i) => i.showSensor)).toEqual([false, false]);
      expect(plan.keys?.showSensor).toBe(true);
    });

    it('never flags regular or previous-pool cars', () => {
      const prev = [car(3)];

      const plan = buildSimulatorCarDrawPlan(
        [car(1), ...prev],
        [],
        0,
        100,
        true,
        'gold',
        prev,
      );

      expect(plan.regular[0].showSensor).toBeUndefined();
      expect(plan.previousPool[0].showSensor).toBeUndefined();
    });
  });

  describe('draw data', () => {
    it('is plain data matching the car, never the car itself', () => {
      const c = car(3);

      const plan = buildSimulatorCarDrawPlan([c], [], 0, 100, true);
      const { data } = plan.regular[0];

      expect(data).toEqual(c.toDrawData());
      expect(data).not.toBe(c);
      expect('update' in data).toBe(false);
      expect('brain' in data).toBe(false);
    });

    it('converts each distinct car once per call', () => {
      const c = car(3);
      let conversions = 0;
      const original = c.toDrawData.bind(c);
      c.toDrawData = () => {
        conversions++;
        return original();
      };

      buildSimulatorCarDrawPlan([c, c], [c], 0, 100, true, 'gold', [c]);

      expect(conversions).toBe(1);
    });
  });

  describe('settings', () => {
    it('applies the default colors and unbounded horizontal culling', () => {
      const plan = buildSimulatorCarDrawPlan([], [], -50, 150, false);

      expect(plan).toMatchObject({
        viewportTop: -50,
        viewportBottom: 150,
        viewportLeft: -Infinity,
        viewportRight: Infinity,
        drawMasks: false,
        poolColor: 'gold',
        previousPoolColor: 'deepskyblue',
      });
    });

    it('forwards explicit colors and bounds', () => {
      const plan = buildSimulatorCarDrawPlan(
        [],
        [],
        1,
        2,
        true,
        'red',
        [],
        'blue',
        3,
        4,
      );

      expect(plan).toMatchObject({
        viewportTop: 1,
        viewportBottom: 2,
        viewportLeft: 3,
        viewportRight: 4,
        drawMasks: true,
        poolColor: 'red',
        previousPoolColor: 'blue',
      });
    });
  });

  describe('culling by the frame rectangle', () => {
    /** What `viewport.getVisibleBounds()` returns for a 1000×600 canvas. */
    const visibleAt = (zoom: number, cx = 0, cy = 0) => ({
      minX: cx - 500 * zoom,
      maxX: cx + 500 * zoom,
      minY: cy - 300 * zoom,
      maxY: cy + 300 * zoom,
    });
    const at = (x: number, y: number): Car => {
      const c = makeCar({ x, y, controlType: 'AI' });
      c.type = 'AI';
      return c;
    };
    const planFor = (cars: Car[], zoom: number) => {
      const b = carCullBounds(visibleAt(zoom));
      return buildSimulatorCarDrawPlan(
        cars,
        [],
        b.top,
        b.bottom,
        true,
        'gold',
        [],
        'deepskyblue',
        b.left,
        b.right,
      );
    };

    it('the bounds are the visible rectangle plus a margin', () => {
      expect(carCullBounds(visibleAt(2, 100, -50))).toEqual({
        top: -650 - WORLD_CULL_MARGIN_PX,
        bottom: 550 + WORLD_CULL_MARGIN_PX,
        left: -900 - WORLD_CULL_MARGIN_PX,
        right: 1100 + WORLD_CULL_MARGIN_PX,
      });
      expect(carCullBounds(visibleAt(1), 0)).toEqual({
        top: -300,
        bottom: 300,
        left: -500,
        right: 500,
      });
    });

    it('zoomed far out, a car near the edge of the screen is in the plan', () => {
      // Zoom 10: the screen shows ±5000 × ±3000. The old rule (view centre ±
      // two canvases = ±2000 × ±1200) dropped these cars although they were
      // on screen.
      const nearEdge = [
        at(0.9 * 5000, 0),
        at(-0.9 * 5000, 0.9 * 3000),
        at(0, -0.9 * 3000),
      ];

      expect(xs(planFor(nearEdge, 10).regular)).toEqual([4500, -4500, 0]);
    });

    it('zoomed in, a car far off screen is left out before it is converted', () => {
      const onScreen = at(100, 100);
      const offScreen = at(1900, 0); // inside the old ±2000 box, not on screen
      let conversions = 0;
      const original = offScreen.toDrawData.bind(offScreen);
      offScreen.toDrawData = () => {
        conversions++;
        return original();
      };

      const plan = planFor([onScreen, offScreen], 1);

      expect(xs(plan.regular)).toEqual([100]);
      expect(conversions).toBe(0);
    });

    it('a car in the margin just outside the screen is still in the plan', () => {
      const cars = [
        at(500 + WORLD_CULL_MARGIN_PX - 1, 0),
        at(500 + WORLD_CULL_MARGIN_PX + 1, 0),
      ];

      expect(xs(planFor(cars, 1).regular)).toEqual([
        500 + WORLD_CULL_MARGIN_PX - 1,
      ]);
    });

    it('pool and KEYS cars are in the plan wherever they are', () => {
      const far = at(90000, 90000);
      const keys = at(-90000, 0);
      keys.type = 'KEYS';
      const b = carCullBounds(visibleAt(1));

      const plan = buildSimulatorCarDrawPlan(
        [far, keys],
        [far],
        b.top,
        b.bottom,
        true,
        'gold',
        [],
        'deepskyblue',
        b.left,
        b.right,
      );

      expect(xs(plan.currentPool)).toEqual([90000]);
      expect(plan.keys?.data.x).toBe(-90000);
    });
  });
});
