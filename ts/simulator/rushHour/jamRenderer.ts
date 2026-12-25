import type { VisibleWorldRect } from '../../math/primitives/rect.js';
import type { XY } from '../../math/serialization.js';
import { LANE_WIDTH_PX } from '../../math/worldUnits.js';
import type { CarPlacement } from '../../simulation/flow/carPlacement.js';
import type { FlowMetrics } from '../../simulation/flow/flowMetrics.js';
import { SPEED_BANDS, speedBand } from '../../simulation/flow/speedBands.js';

/** Roads with less traffic so far (seconds, all cars) stay uncoloured. */
const LEAST_TRAFFIC = 60;
/** A coloured lane never gets thinner than this on the screen (px). */
const MIN_SCREEN_LANE = 3;

/** Colours the roads by how fast the cars got along on them so far. */
export function drawRoadSpeeds(
  ctx: CanvasRenderingContext2D,
  placement: CarPlacement,
  metrics: FlowMetrics,
  visible: VisibleWorldRect,
  zoom: number,
): void {
  const lanesByBand: XY[][][] = SPEED_BANDS.map(() => []);
  for (const { link, points } of placement.lanesIn(visible)) {
    if (metrics.spent[link] < LEAST_TRAFFIC) continue;
    lanesByBand[speedBand(metrics.speedShare(link), 1)].push(points);
  }
  ctx.save();
  ctx.lineWidth = Math.max(LANE_WIDTH_PX, MIN_SCREEN_LANE * zoom);
  ctx.lineJoin = 'round';
  ctx.globalAlpha = 0.7;
  // Free roads first, so that a slow one is never hidden under them.
  for (let band = SPEED_BANDS.length - 1; band >= 0; band--) {
    ctx.beginPath();
    for (const points of lanesByBand[band]) {
      ctx.moveTo(points[0].x, points[0].y);
      for (const { x, y } of points.slice(1)) ctx.lineTo(x, y);
    }
    ctx.strokeStyle = SPEED_BANDS[band].color;
    ctx.stroke();
  }
  ctx.restore();
}

const PIN_RADIUS = 11;

/**
 * The numbers of the list of worst places, on the map. They keep their size on
 * the screen.
 * @param selected - Index of the place the user went to; -1 = none.
 */
export function drawPlacePins(
  ctx: CanvasRenderingContext2D,
  places: readonly XY[],
  selected: number,
  zoom: number,
): void {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${12 * zoom}px sans-serif`;
  // The worst place last, on top of the others.
  for (let i = places.length - 1; i >= 0; i--) {
    const { x, y } = places[i];
    ctx.beginPath();
    ctx.arc(x, y, PIN_RADIUS * zoom, 0, 2 * Math.PI);
    ctx.fillStyle = i === selected ? '#fff' : '#16161d';
    ctx.fill();
    ctx.lineWidth = 2 * zoom;
    ctx.strokeStyle = i === selected ? '#16161d' : '#fff';
    ctx.stroke();
    ctx.fillStyle = i === selected ? '#16161d' : '#fff';
    ctx.fillText(String(i + 1), x, y);
  }
  ctx.restore();
}
