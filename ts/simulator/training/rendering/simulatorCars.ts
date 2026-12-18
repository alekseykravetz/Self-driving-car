import {
  CarRenderer,
  type CarDrawData,
} from '../../../car/rendering/carRenderer.js';

/** One car to draw, as plain draw data (never a live `Car`). */
export interface SimulatorCarDrawItem {
  data: CarDrawData;
  /** Draw this car's sensor rays. */
  showSensor?: boolean;
}

/**
 * Everything the simulator car pass needs, already classified into layers.
 *
 * Pool collections are best-first (index 0 = top rank). The renderer walks
 * them back-to-front so the top-ranked car is painted last, on top.
 */
export interface SimulatorCarDrawPlan {
  /** Ordinary population cars — drawn first, semi-transparent. */
  regular: SimulatorCarDrawItem[];
  /** Cars inherited from the previous generation's pool (best-first). */
  previousPool: SimulatorCarDrawItem[];
  /** Current best pool (best-first). */
  currentPool: SimulatorCarDrawItem[];
  /** The user-driven car, drawn last. */
  keys?: SimulatorCarDrawItem;
  /** Visible world bounds used for culling. */
  viewportTop: number;
  viewportBottom: number;
  viewportLeft: number;
  viewportRight: number;
  /** Draw sprite masks for regular and KEYS cars (pool cars always do). */
  drawMasks: boolean;
  poolColor: string;
  previousPoolColor: string;
}

// Created on first draw: constructing a CarRenderer touches `Image`, and this
// module must stay importable outside the browser (unit tests).
let renderer: CarRenderer | null = null;

/**
 * Draws the simulator cars from a prepared {@link SimulatorCarDrawPlan}:
 * regular cars, then previous-pool cars, then current-pool cars, then the
 * KEYS car. Pure rendering — classification lives in the domain adapter
 * (`../simulatorCarDrawPlan.ts`).
 */
export function drawSimulatorCars(
  ctx: CanvasRenderingContext2D,
  plan: SimulatorCarDrawPlan,
): void {
  renderer ??= new CarRenderer();
  const { viewportTop, viewportBottom, viewportLeft, viewportRight } = plan;

  // 1. Regular AI cars — semi-transparent. Set the shared alpha once for the
  // whole batch instead of paying for a per-car save/restore pair (the regular
  // cars are the bulk of the population).
  ctx.globalAlpha = 0.2;
  for (let i = 0; i < plan.regular.length; i++) {
    const { data } = plan.regular[i];
    if (
      data.y > viewportTop &&
      data.y < viewportBottom &&
      data.x > viewportLeft &&
      data.x < viewportRight
    ) {
      renderer.draw(ctx, data, { showMask: plan.drawMasks });
    }
  }
  ctx.globalAlpha = 1;

  // 2. Prev pool cars — full opacity, mask + name, no sensors (draw low-rank first)
  for (let i = plan.previousPool.length - 1; i >= 0; i--) {
    const { data } = plan.previousPool[i];
    if (data.y > viewportTop && data.y < viewportBottom) {
      renderer.draw(ctx, data, {
        showMask: true,
        showName: true,
        colorOverride: plan.previousPoolColor,
      });
    }
  }

  // 3. Current pool cars — full opacity, mask + name, rays for the selected car.
  for (let i = plan.currentPool.length - 1; i >= 0; i--) {
    const { data, showSensor } = plan.currentPool[i];
    if (data.y > viewportTop && data.y < viewportBottom) {
      renderer.draw(ctx, data, {
        showSensor,
        showMask: true,
        showName: true,
        colorOverride: plan.poolColor,
      });
    }
  }

  // 4. KEYS (user-controlled) car — full opacity; sensor rays shown when the
  // user is tracking it (so they can debug driving with the sensor visible).
  const keys = plan.keys;
  if (keys && keys.data.y > viewportTop && keys.data.y < viewportBottom) {
    renderer.draw(ctx, keys.data, {
      showMask: plan.drawMasks,
      showSensor: keys.showSensor,
    });
  }
}
