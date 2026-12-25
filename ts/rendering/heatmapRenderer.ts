import type { HeatmapGrid } from '../math/heatmapGrid.js';
import type { VisibleWorldRect } from '../math/primitives/rect.js';

export type { VisibleWorldRect } from '../math/primitives/rect.js';

/**
 * What the colour of a cell says: how often a car was there, or how much time
 * the cars lost there. A busy road where everybody drives freely is red in the
 * first and empty in the second.
 */
export type HeatmapMeasure = 'occupancy' | 'lostTime';

/** One colour, the stronger the more time was lost. */
const LOST_COLOR = '#ff2d2d';
/** Cells below this (cars standing there, on average) stay empty. */
const LEAST_LOST = 0.01;

/**
 * Renders a {@link HeatmapGrid} as a translucent colour overlay on the game
 * canvas.
 *
 * Cells are painted directly onto the supplied context (which already has the
 * viewport transform applied), so world-space `fillRect` calls land in the
 * right place. Only cells intersecting the visible world rect are drawn — for a
 * 2000×2000px viewport at 150px cells that is ~196 cells per frame, cheap
 * enough to run every render pass without an offscreen cache.
 *
 * By default the occupancy ratio (`occupancyFrames / totalFrames`) is mapped
 * through a four-stop gradient: blue → cyan → yellow → red.
 */
export class HeatmapRenderer {
  #measure: HeatmapMeasure;
  #grid: HeatmapGrid;
  /** Translucency of the overlay (kept low so cars stay visible). */
  #alpha: number = 0.35;

  constructor(grid: HeatmapGrid, measure: HeatmapMeasure = 'occupancy') {
    this.#grid = grid;
    this.#measure = measure;
  }

  /** Override the overlay alpha (0–1). */
  setAlpha(alpha: number): void {
    this.#alpha = Math.max(0, Math.min(1, alpha));
  }

  /**
   * Paint the heatmap. Call after the world + cars have been drawn, while the
   * viewport transform is still applied to `ctx`.
   */
  draw(ctx: CanvasRenderingContext2D, rect: VisibleWorldRect): void {
    const total = this.#grid.totalFrames;
    if (total <= 0) return;

    const cellSize = this.#grid.cellSize;
    const minCol = Math.floor(rect.minX / cellSize);
    const maxCol = Math.floor(rect.maxX / cellSize);
    const minRow = Math.floor(rect.minY / cellSize);
    const maxRow = Math.floor(rect.maxY / cellSize);

    const cells = this.#grid.getHeatmapData();
    const alpha = this.#alpha;
    ctx.save();
    ctx.globalAlpha = alpha;
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      if (
        cell.col < minCol ||
        cell.col > maxCol ||
        cell.row < minRow ||
        cell.row > maxRow
      ) {
        continue;
      }
      if (this.#measure === 'lostTime') {
        const lost = Math.min(1, cell.lostFrames / total);
        if (lost < LEAST_LOST) continue;
        ctx.globalAlpha = 0.15 + 0.7 * Math.sqrt(lost);
        ctx.fillStyle = LOST_COLOR;
      } else {
        ctx.fillStyle = occupancyColor(cell.occupancyFrames / total);
      }
      ctx.fillRect(
        cell.col * cellSize,
        cell.row * cellSize,
        cellSize,
        cellSize,
      );
    }
    ctx.restore();
  }
}

/**
 * Occupancy ratio (0–1) → RGBA colour string, lerped through
 * blue → cyan → yellow → red.
 */
export function occupancyColor(ratio: number): string {
  const r = Math.max(0, Math.min(1, ratio));
  const stops: ReadonlyArray<readonly [number, number, number]> = [
    [0, 0, 255], // blue
    [0, 255, 255], // cyan
    [255, 255, 0], // yellow
    [255, 0, 0], // red
  ];
  const seg = r * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(seg));
  const t = seg - i;
  const [r0, g0, b0] = stops[i];
  const [r1, g1, b1] = stops[i + 1];
  const R = Math.round(r0 + (r1 - r0) * t);
  const G = Math.round(g0 + (g1 - g0) * t);
  const B = Math.round(b0 + (b1 - b0) * t);
  return `rgb(${R}, ${G}, ${B})`;
}
