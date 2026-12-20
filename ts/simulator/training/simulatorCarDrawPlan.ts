import type { Car } from '../../car/car.js';
import type { CarDrawData } from '../../car/rendering/carRenderer.js';
import {
  drawSimulatorCars as renderSimulatorCars,
  type SimulatorCarDrawItem,
  type SimulatorCarDrawPlan,
} from './rendering/simulatorCars.js';
import type { VisibleWorldRect } from '../../math/primitives/rect.js';
import { WORLD_CULL_MARGIN_PX } from '../../world/worldViewCulling.js';

/**
 * The car cull bounds of a frame: its visible rectangle
 * (`viewport.getVisibleBounds()`) grown by a margin, so a car straddling the
 * screen edge is still drawn. Because the rectangle follows the zoom, every
 * car on screen is inside the bounds at any zoom.
 */
export function carCullBounds(
  visible: VisibleWorldRect,
  margin: number = WORLD_CULL_MARGIN_PX,
): { top: number; bottom: number; left: number; right: number } {
  return {
    top: visible.minY - margin,
    bottom: visible.maxY + margin,
    left: visible.minX - margin,
    right: visible.maxX + margin,
  };
}

/**
 * Classifies the simulation's cars into the layers the renderer draws and
 * converts each `Car` to plain draw data. This is the domain side of the
 * boundary: it knows about pool membership and car types, the renderer does
 * not.
 *
 * Each distinct car is converted once per call, so a car that appears in more
 * than one collection shares a single draw-data object. A regular car outside
 * the cull bounds is left out before it is converted: with thousands of cars
 * and a few on screen, the conversion is the cost.
 *
 * @param cars - The complete array of cars in the simulation.
 * @param bestPool - The pool of top-performing cars (current generation), best-first.
 * @param viewportTop - The top y-boundary of the visible viewport.
 * @param viewportBottom - The bottom y-boundary of the visible viewport.
 * @param drawMasks - Whether to draw the car masks.
 * @param poolColor - The color to highlight the current pool cars (default: 'gold').
 * @param prevPoolCars - Cars inherited from the previous generation's pool, best-first.
 * @param prevPoolColor - The color to highlight prev pool cars (default: 'deepskyblue').
 * @param viewportLeft - The left x-boundary of the visible viewport (default: no cull).
 * @param viewportRight - The right x-boundary of the visible viewport (default: no cull).
 * @param keysShowSensor - Whether the KEYS car shows its sensor rays.
 * @param sensorCar - The pool car whose sensor rays should be shown (default: rank #1).
 */
export function buildSimulatorCarDrawPlan(
  cars: Car[],
  bestPool: Car[],
  viewportTop: number,
  viewportBottom: number,
  drawMasks: boolean,
  poolColor: string = 'gold',
  prevPoolCars: Car[] = [],
  prevPoolColor: string = 'deepskyblue',
  viewportLeft: number = -Infinity,
  viewportRight: number = Infinity,
  keysShowSensor: boolean = false,
  sensorCar?: Car,
): SimulatorCarDrawPlan {
  const poolSet = new Set<Car>(bestPool);
  const prevPoolSet = new Set<Car>(prevPoolCars);

  const drawData = new Map<Car, CarDrawData>();
  const dataOf = (car: Car): CarDrawData => {
    let data = drawData.get(car);
    if (!data) {
      data = car.toDrawData();
      drawData.set(car, data);
    }
    return data;
  };

  // Regular AI cars: everything that is neither highlighted nor the KEYS car.
  const regular: SimulatorCarDrawItem[] = [];
  let keysCar: Car | undefined;
  for (let i = 0; i < cars.length; i++) {
    const car = cars[i];
    if (car.type === 'KEYS') {
      keysCar ??= car;
      continue;
    }
    if (poolSet.has(car) || prevPoolSet.has(car)) continue;
    // The renderer's own test for this layer, applied before the conversion.
    if (
      !(
        car.y > viewportTop &&
        car.y < viewportBottom &&
        car.x > viewportLeft &&
        car.x < viewportRight
      )
    ) {
      continue;
    }
    regular.push({ data: dataOf(car) });
  }

  // Prev pool cars, minus any that are also in the current pool (drawn there).
  const previousPool: SimulatorCarDrawItem[] = [];
  for (let i = 0; i < prevPoolCars.length; i++) {
    const car = prevPoolCars[i];
    if (poolSet.has(car)) continue;
    previousPool.push({ data: dataOf(car) });
  }

  // Current pool cars; sensor rays follow the selected car, else rank #1.
  const currentPool: SimulatorCarDrawItem[] = [];
  for (let i = 0; i < bestPool.length; i++) {
    const car = bestPool[i];
    currentPool.push({
      data: dataOf(car),
      showSensor: sensorCar ? car === sensorCar : i === 0,
    });
  }

  return {
    regular,
    previousPool,
    currentPool,
    keys: keysCar
      ? { data: dataOf(keysCar), showSensor: keysShowSensor }
      : undefined,
    viewportTop,
    viewportBottom,
    viewportLeft,
    viewportRight,
    drawMasks,
    poolColor,
    previousPoolColor: prevPoolColor,
  };
}

/**
 * Draws the simulator cars (regular AI cars, pool cars, prev pool cars, and
 * KEYS car) on the game canvas. Builds the plain render plan from the domain
 * cars and hands it to the pure renderer; see
 * {@link buildSimulatorCarDrawPlan} for the parameters.
 */
export function drawSimulatorCars(
  ctx: CanvasRenderingContext2D,
  cars: Car[],
  bestPool: Car[],
  viewportTop: number,
  viewportBottom: number,
  drawMasks: boolean,
  poolColor: string = 'gold',
  prevPoolCars: Car[] = [],
  prevPoolColor: string = 'deepskyblue',
  viewportLeft: number = -Infinity,
  viewportRight: number = Infinity,
  keysShowSensor: boolean = false,
  sensorCar?: Car,
): void {
  renderSimulatorCars(
    ctx,
    buildSimulatorCarDrawPlan(
      cars,
      bestPool,
      viewportTop,
      viewportBottom,
      drawMasks,
      poolColor,
      prevPoolCars,
      prevPoolColor,
      viewportLeft,
      viewportRight,
      keysShowSensor,
      sensorCar,
    ),
  );
}
