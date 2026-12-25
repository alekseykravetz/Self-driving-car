import type { VisibleWorldRect } from '../math/primitives/rect.js';

/**
 * Draws the part of a picture that lies in `rect`, in world coordinates, for
 * a zoom of so many world px per screen px.
 */
export type DrawTile = (
  ctx: CanvasRenderingContext2D,
  rect: VisibleWorldRect,
  zoom: number,
) => void;

/** Screen pixels along the side of a tile, without its rim. */
const TILE_SIZE = 512;
/** Pixels that neighbours overlap, so that no seam shows between them. */
const RIM = 1;
/** Tiles kept at least: a few screens full of them (1 MB each). */
const TILES_KEPT = 120;
/** A missing tile is stood in for by one up to this many levels away. */
const LEVELS_SEARCHED = 3;
/** Milliseconds of drawing new tiles per frame; at least one is drawn. */
const FRAME_BUDGET = 8;
/** The same for a picture of which nothing can be shown yet. */
const FIRST_FRAME_BUDGET = 200;

interface TileSpot {
  level: number;
  column: number;
  row: number;
}

interface Tile {
  canvas: HTMLCanvasElement;
  /** The last frame that used it. */
  usedIn: number;
}

/**
 * Keeps a large picture that never changes as bitmaps, so that a frame copies
 * a few dozen of them instead of drawing tens of thousands of lines.
 *
 * The tiles of level `n` are drawn for a zoom of `2ⁿ` world px per screen px
 * and shown from there up to the next level, so they are never enlarged. They
 * are made a few per frame, from the middle of the screen outwards; until a
 * tile is ready, a coarser or finer one takes its place.
 */
export class TileCache {
  #drawTile: DrawTile;
  #createCanvas: () => HTMLCanvasElement;
  #tiles = new Map<string, Tile>();
  #frame = 0;

  constructor(
    drawTile: DrawTile,
    createCanvas = (): HTMLCanvasElement => document.createElement('canvas'),
  ) {
    this.#drawTile = drawTile;
    this.#createCanvas = createCanvas;
  }

  /** Forgets everything: the picture has changed. */
  clear(): void {
    this.#tiles.clear();
  }

  /**
   * Draws what is visible of the picture on a context in world coordinates.
   * @param zoom - World px per screen px.
   * @returns Whether every tile was ready.
   */
  draw(
    ctx: CanvasRenderingContext2D,
    visible: VisibleWorldRect,
    zoom: number,
  ): boolean {
    this.#frame++;
    const spots = spotsIn(visible, Math.floor(Math.log2(zoom)));
    const budget = this.#tiles.size > 0 ? FRAME_BUDGET : FIRST_FRAME_BUDGET;
    const start = performance.now();
    let missing = spots.filter((spot) => !this.#tiles.has(keyOf(spot)));
    while (missing.length > 0) {
      this.#make(missing[0]);
      missing = missing.slice(1);
      if (performance.now() - start >= budget) break;
    }
    // Under the ready ones, which may overlap them by their rims.
    for (const spot of missing) this.#drawStandIn(ctx, spot);
    for (const spot of spots) this.#copy(ctx, spot);
    this.#forgetOld();
    return missing.length === 0;
  }

  #make(spot: TileSpot): void {
    const zoom = 2 ** spot.level;
    const { minX, minY, maxX, maxY } = rectOf(spot, RIM);
    const canvas = this.#createCanvas();
    canvas.width = canvas.height = TILE_SIZE + 2 * RIM;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(1 / zoom, 1 / zoom);
    ctx.translate(-minX, -minY);
    this.#drawTile(ctx, { minX, minY, maxX, maxY }, zoom);
    this.#tiles.set(keyOf(spot), { canvas, usedIn: this.#frame });
  }

  #copy(ctx: CanvasRenderingContext2D, spot: TileSpot): boolean {
    const tile = this.#tiles.get(keyOf(spot));
    if (!tile) return false;
    tile.usedIn = this.#frame;
    const { minX, minY, maxX, maxY } = rectOf(spot, RIM);
    ctx.drawImage(tile.canvas, minX, minY, maxX - minX, maxY - minY);
    return true;
  }

  /** The same place from a coarser tile, or else from finer ones. */
  #drawStandIn(ctx: CanvasRenderingContext2D, spot: TileSpot): void {
    for (let up = 1; up <= LEVELS_SEARCHED; up++) {
      const share = 2 ** up;
      const coarse = {
        level: spot.level + up,
        column: Math.floor(spot.column / share),
        row: Math.floor(spot.row / share),
      };
      const tile = this.#tiles.get(keyOf(coarse));
      if (!tile) continue;
      tile.usedIn = this.#frame;
      const side = TILE_SIZE / share;
      const { minX, minY, maxX, maxY } = rectOf(spot);
      ctx.drawImage(
        tile.canvas,
        RIM + (spot.column - coarse.column * share) * side,
        RIM + (spot.row - coarse.row * share) * side,
        side,
        side,
        minX,
        minY,
        maxX - minX,
        maxY - minY,
      );
      return;
    }
    for (const finer of childrenOf(spot)) {
      if (this.#copy(ctx, finer)) continue;
      for (const finest of childrenOf(finer)) this.#copy(ctx, finest);
    }
  }

  #forgetOld(): void {
    if (this.#tiles.size <= TILES_KEPT) return;
    const byAge = [...this.#tiles].sort((a, b) => a[1].usedIn - b[1].usedIn);
    for (const [key, { usedIn }] of byAge) {
      if (this.#tiles.size <= TILES_KEPT || usedIn === this.#frame) return;
      this.#tiles.delete(key);
    }
  }
}

const keyOf = ({ level, column, row }: TileSpot): string =>
  `${level},${column},${row}`;

/** @param rim - Screen pixels to add on every side. */
function rectOf(
  { level, column, row }: TileSpot,
  rim: number = 0,
): VisibleWorldRect {
  const zoom = 2 ** level;
  const side = TILE_SIZE * zoom;
  return {
    minX: column * side - rim * zoom,
    minY: row * side - rim * zoom,
    maxX: (column + 1) * side + rim * zoom,
    maxY: (row + 1) * side + rim * zoom,
  };
}

/** The tiles of a level that cover a rectangle, the middle ones first. */
function spotsIn(rect: VisibleWorldRect, level: number): TileSpot[] {
  const side = TILE_SIZE * 2 ** level;
  const middleX = (rect.minX + rect.maxX) / 2 / side - 0.5;
  const middleY = (rect.minY + rect.maxY) / 2 / side - 0.5;
  const spots: TileSpot[] = [];
  const lastColumn = Math.floor(rect.maxX / side);
  const lastRow = Math.floor(rect.maxY / side);
  for (let row = Math.floor(rect.minY / side); row <= lastRow; row++) {
    for (
      let column = Math.floor(rect.minX / side);
      column <= lastColumn;
      column++
    ) {
      spots.push({ level, column, row });
    }
  }
  const distance = ({ column, row }: TileSpot): number =>
    Math.hypot(column - middleX, row - middleY);
  return spots.sort((a, b) => distance(a) - distance(b));
}

function childrenOf({ level, column, row }: TileSpot): TileSpot[] {
  return [0, 1, 2, 3].map((i) => ({
    level: level - 1,
    column: column * 2 + (i % 2),
    row: row * 2 + (i >> 1),
  }));
}
