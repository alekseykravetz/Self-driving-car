import { drawCar } from '../../car/rendering/carRenderer.js';
import { LANE_WIDTH_PX, metersToWorldPixels } from '../../math/worldUnits.js';
import type { PlacedCar } from '../../simulation/flow/carPlacement.js';
import { CAR_LENGTH } from '../../simulation/flow/flowEngine.js';
import { SPEED_BANDS } from '../../simulation/flow/speedBands.js';

const LENGTH = metersToWorldPixels(CAR_LENGTH);
const WIDTH = LANE_WIDTH_PX / 2;

/** World pixels per screen pixel from which a car is a plain rectangle. */
const PLAIN_CAR_ZOOM = 4;
/** A plain car never gets smaller than this on the screen (px). */
const MIN_SCREEN_LENGTH = 7;
const MIN_SCREEN_WIDTH = 4;

/**
 * Draws the cars of the traffic flow in the colour of their speed: the sprite
 * close by, rectangles with one fill per colour from far away.
 */
export function drawFlowCars(
  ctx: CanvasRenderingContext2D,
  cars: readonly PlacedCar[],
  zoom: number,
): void {
  if (zoom >= PLAIN_CAR_ZOOM) {
    drawPlainCars(ctx, cars, zoom);
    return;
  }
  for (const { x, y, angle, band } of cars) {
    drawCar(ctx, {
      x,
      y,
      angle,
      width: WIDTH,
      height: LENGTH,
      color: SPEED_BANDS[band].color,
      damaged: false,
      polygon: [],
    });
  }
}

function drawPlainCars(
  ctx: CanvasRenderingContext2D,
  cars: readonly PlacedCar[],
  zoom: number,
): void {
  const halfLength = Math.max(LENGTH, MIN_SCREEN_LENGTH * zoom) / 2;
  const halfWidth = Math.max(WIDTH, MIN_SCREEN_WIDTH * zoom) / 2;
  // Free cars first, so that a jam is never hidden under them.
  for (let band = SPEED_BANDS.length - 1; band >= 0; band--) {
    ctx.beginPath();
    for (const car of cars) {
      if (car.band !== band) continue;
      const forwardX = -Math.sin(car.angle) * halfLength;
      const forwardY = -Math.cos(car.angle) * halfLength;
      const sideX = Math.cos(car.angle) * halfWidth;
      const sideY = -Math.sin(car.angle) * halfWidth;
      // No `closePath()`: a fill closes by itself, and in a path of thousands
      // of cars that call took Chrome most of the frame.
      ctx.moveTo(car.x + forwardX + sideX, car.y + forwardY + sideY);
      ctx.lineTo(car.x + forwardX - sideX, car.y + forwardY - sideY);
      ctx.lineTo(car.x - forwardX - sideX, car.y - forwardY - sideY);
      ctx.lineTo(car.x - forwardX + sideX, car.y - forwardY + sideY);
    }
    ctx.fillStyle = SPEED_BANDS[band].color;
    ctx.fill();
  }
}
