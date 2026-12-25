import type { VisibleWorldRect } from '../../math/primitives/rect.js';
import type { XY } from '../../math/serialization.js';
import { LANE_WIDTH_PX } from '../../math/worldUnits.js';
import type { CarPlacement } from '../../simulation/flow/carPlacement.js';
import type { FlowMetrics } from '../../simulation/flow/flowMetrics.js';
import type { RoadNetwork } from '../../simulation/flow/roadNetwork.js';
import { changeBand } from '../../simulation/flow/runComparison.js';
import type { ChangeBand } from '../../simulation/flow/runComparison.js';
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
  // Free roads first, so that a slow one is never hidden under them.
  const colors = SPEED_BANDS.map(({ color }) => color).reverse();
  drawLanes(ctx, placement, visible, zoom, colors, (link) =>
    metrics.spent[link] < LEAST_TRAFFIC
      ? null
      : SPEED_BANDS[speedBand(metrics.speedShare(link), 1)].color,
  );
}

/** Blue = less time lost, red = more: also told apart by the colour-blind. */
const CHANGE_COLORS: Record<ChangeBand, string> = {
  less: '#8ec5ff',
  more: '#ff9a8a',
  'much-less': '#1f6fe0',
  'much-more': '#d1201f',
};

/** Colours the roads where a run lost more or less time than another one. */
export function drawRoadChanges(
  ctx: CanvasRenderingContext2D,
  placement: CarPlacement,
  network: RoadNetwork,
  change: Float32Array,
  visible: VisibleWorldRect,
  zoom: number,
): void {
  const colors = Object.values(CHANGE_COLORS);
  drawLanes(ctx, placement, visible, zoom, colors, (link) => {
    const band = changeBand(network, change, link);
    return band && CHANGE_COLORS[band];
  });
}

/**
 * @param colors - All colours, the one on top last.
 * @param colorOf - The colour of a link; `null` = none.
 */
function drawLanes(
  ctx: CanvasRenderingContext2D,
  placement: CarPlacement,
  visible: VisibleWorldRect,
  zoom: number,
  colors: readonly string[],
  colorOf: (link: number) => string | null,
): void {
  const lanes = new Map(colors.map((color) => [color, [] as XY[][]]));
  for (const { link, points } of placement.lanesIn(visible)) {
    const color = colorOf(link);
    if (color) lanes.get(color)!.push(points);
  }
  ctx.save();
  ctx.lineWidth = Math.max(LANE_WIDTH_PX, MIN_SCREEN_LANE * zoom);
  ctx.lineJoin = 'round';
  ctx.globalAlpha = 0.7;
  for (const [color, lines] of lanes) {
    ctx.beginPath();
    for (const points of lines) addLine(ctx, points);
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  ctx.restore();
}

function addLine(ctx: CanvasRenderingContext2D, points: readonly XY[]): void {
  ctx.moveTo(points[0].x, points[0].y);
  for (const { x, y } of points.slice(1)) ctx.lineTo(x, y);
}

/** Closed roads look like a barrier: red with white bars, at any zoom. */
export function drawClosedRoads(
  ctx: CanvasRenderingContext2D,
  roads: readonly (readonly XY[])[],
  zoom: number,
): void {
  if (roads.length === 0) return;
  ctx.save();
  ctx.lineWidth = Math.max(2 * LANE_WIDTH_PX, 5 * zoom);
  ctx.lineCap = 'butt';
  ctx.beginPath();
  for (const points of roads) addLine(ctx, points);
  ctx.strokeStyle = '#d1201f';
  ctx.stroke();
  const bar = ctx.lineWidth;
  ctx.setLineDash([bar, bar]);
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  ctx.restore();
}

const PIN_RADIUS = 11;

/** The letters of the city exits on the map, in squares. */
export function drawExitPins(
  ctx: CanvasRenderingContext2D,
  exits: readonly { point: XY; letter: string }[],
  zoom: number,
): void {
  const side = 2 * PIN_RADIUS * zoom;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${12 * zoom}px sans-serif`;
  ctx.lineWidth = 2 * zoom;
  for (const { point, letter } of exits) {
    ctx.fillStyle = '#1f6fe0';
    ctx.fillRect(point.x - side / 2, point.y - side / 2, side, side);
    ctx.strokeStyle = '#fff';
    ctx.strokeRect(point.x - side / 2, point.y - side / 2, side, side);
    ctx.fillStyle = '#fff';
    ctx.fillText(letter, point.x, point.y);
  }
  ctx.restore();
}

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
