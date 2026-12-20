import { CellIndex } from './cellIndex.js';

/** Axis-aligned box in world space. */
export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Default cell edge (world px) of a static index. */
export const STATIC_INDEX_CELL_SIZE = 400;

/**
 * A fixed list of items with a box each, answering "which items' boxes overlap
 * this rectangle" without scanning the list.
 *
 * The answer is EXACT and in the original order of `items` — the same items,
 * in the same order, as `items.filter(boxOverlaps)`. Drawing order is
 * load-bearing in this project (tier-sorted asphalt, painter's order), so a
 * caller may swap a linear scan for a query and draw the same pixels.
 *
 * Built once for geometry that does not move (road borders, envelopes, graph
 * segments, buildings, trees); the owner rebuilds it when that geometry
 * changes.
 */
export class StaticIndex<T> {
  readonly items: readonly T[];
  #cells: CellIndex;
  // Boxes, four numbers per item: minX, minY, maxX, maxY.
  #boxes: Float64Array;
  #scratch: number[] = [];

  /**
   * @param items - The list to index. Not copied: do not mutate it afterwards.
   * @param boxOf - Writes an item's box into `out`.
   */
  constructor(
    items: readonly T[],
    boxOf: (item: T, out: Box) => void,
    cellSize: number = STATIC_INDEX_CELL_SIZE,
  ) {
    this.items = items;
    this.#cells = new CellIndex(cellSize);
    this.#boxes = new Float64Array(items.length * 4);
    const box: Box = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    for (let i = 0; i < items.length; i++) {
      boxOf(items[i], box);
      this.#boxes[i * 4] = box.minX;
      this.#boxes[i * 4 + 1] = box.minY;
      this.#boxes[i * 4 + 2] = box.maxX;
      this.#boxes[i * 4 + 3] = box.maxY;
      // An item with no extent (an empty polygon) can never be found.
      if (box.minX <= box.maxX && box.minY <= box.maxY) {
        this.#cells.insertBounds(box.minX, box.minY, box.maxX, box.maxY, i);
      }
    }
  }

  get size(): number {
    return this.items.length;
  }

  #overlaps(
    i: number,
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
  ): boolean {
    const b = this.#boxes;
    const o = i * 4;
    return (
      b[o + 2] >= minX && b[o] <= maxX && b[o + 3] >= minY && b[o + 1] <= maxY
    );
  }

  /**
   * The indices of the items whose box overlaps the rectangle (touching
   * counts), ascending.
   */
  queryIndices(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
  ): number[] {
    const out: number[] = [];
    const count = this.items.length;
    if (count === 0 || !(minX <= maxX) || !(minY <= maxY)) return out;

    // A rectangle spanning more cells than there are items (zoomed far out, or
    // an unbounded rectangle) is answered faster by testing every box.
    const spanned = this.#cells.cellsSpanned(minX, minY, maxX, maxY);
    if (!(spanned <= count)) {
      for (let i = 0; i < count; i++) {
        if (this.#overlaps(i, minX, minY, maxX, maxY)) out.push(i);
      }
      return out;
    }

    const candidates = this.#scratch;
    candidates.length = 0;
    this.#cells.queryRect(minX, minY, maxX, maxY, candidates);
    for (let k = 0; k < candidates.length; k++) {
      const i = candidates[k];
      if (this.#overlaps(i, minX, minY, maxX, maxY)) out.push(i);
    }
    return out.sort(ascending);
  }

  /** The items whose box overlaps the rectangle, in their original order. */
  queryRect(minX: number, minY: number, maxX: number, maxY: number): T[] {
    const indices = this.queryIndices(minX, minY, maxX, maxY);
    const out = new Array<T>(indices.length);
    for (let k = 0; k < indices.length; k++) out[k] = this.items[indices[k]];
    return out;
  }

  /**
   * The items whose box overlaps the square of half-width `radius` around
   * (x, y), in their original order: a superset of everything within `radius`
   * of the point, for a caller that then applies its own exact distance test.
   */
  queryNear(x: number, y: number, radius: number): T[] {
    return this.queryRect(x - radius, y - radius, x + radius, y + radius);
  }
}

const ascending = (a: number, b: number): number => a - b;
