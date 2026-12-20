/**
 * Uniform grid of cells, each holding the ids of the items whose bounding box
 * touches it. The one cell-index core behind every spatial structure of the
 * project: `SpatialHashGrid` (collision borders), `TrafficControlGrid`
 * (lights), `OwnerGrid` (generation) and `StaticIndex` (static world geometry
 * for drawing and the 3D camera).
 *
 * It knows nothing about what an id stands for. Ids are small non-negative
 * integers chosen by the caller, normally an index into the caller's array.
 */
export class CellIndex {
  readonly cellSize: number;
  #cells = new Map<string, number[]>();
  #stamps: Int32Array = new Int32Array(0);
  #queryId = 0;
  #maxId = -1;

  /** @param cellSize - Cell edge in world units; a value <= 0 becomes 1. */
  constructor(cellSize: number) {
    this.cellSize = cellSize > 0 ? cellSize : 1;
  }

  /** How many cells hold at least one id. */
  get cellCount(): number {
    return this.#cells.size;
  }

  /** The cell coordinate a world coordinate falls in. */
  cellOf(value: number): number {
    return Math.floor(value / this.cellSize);
  }

  /** Removes every id. */
  clear(): void {
    this.#cells.clear();
    this.#maxId = -1;
    this.#stamps.fill(0);
    this.#queryId = 0;
  }

  /** Registers `id` in every cell the box overlaps. */
  insertBounds(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    id: number,
  ): void {
    if (id > this.#maxId) this.#maxId = id;
    const minCx = this.cellOf(minX);
    const maxCx = this.cellOf(maxX);
    const minCy = this.cellOf(minY);
    const maxCy = this.cellOf(maxY);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const key = cx + ',' + cy;
        const bucket = this.#cells.get(key);
        if (bucket) {
          // One owner's consecutive edges often land in one cell; cheap dedup.
          if (bucket[bucket.length - 1] !== id) bucket.push(id);
        } else {
          this.#cells.set(key, [id]);
        }
      }
    }
  }

  insertPoint(x: number, y: number, id: number): void {
    this.insertBounds(x, y, x, y, id);
  }

  /**
   * Appends to `out` each id registered in a cell the box overlaps, once, in
   * cell-visit order (x cells ascending, then y cells, then insertion order).
   * A superset of the ids whose box overlaps the query box: callers that need
   * an exact answer test the candidates themselves.
   *
   * Dedup stamps a per-query number on each id, so a query allocates nothing
   * but its result and never hashes.
   */
  queryRect(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    out: number[] = [],
  ): number[] {
    if (this.#stamps.length <= this.#maxId) {
      // Doubling growth keeps reallocation amortized O(1) while ids are added
      // one at a time. A fresh buffer is all zeros, so the counter restarts.
      const cap = Math.max(this.#maxId + 1, this.#stamps.length * 2, 16);
      this.#stamps = new Int32Array(cap);
      this.#queryId = 0;
    } else if (this.#queryId >= 0x7ffffffe) {
      // The stamp is a 32-bit integer: start over before the counter wraps.
      this.#stamps.fill(0);
      this.#queryId = 0;
    }
    const minCx = this.cellOf(minX);
    const maxCx = this.cellOf(maxX);
    const minCy = this.cellOf(minY);
    const maxCy = this.cellOf(maxY);
    const queryId = ++this.#queryId;
    const stamps = this.#stamps;
    const cells = this.#cells;
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const bucket = cells.get(cx + ',' + cy);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const id = bucket[i];
          if (stamps[id] !== queryId) {
            stamps[id] = queryId;
            out.push(id);
          }
        }
      }
    }
    return out;
  }

  /** {@link queryRect} over the square of half-width `radius` around (x, y). */
  query(x: number, y: number, radius: number, out: number[] = []): number[] {
    return this.queryRect(x - radius, y - radius, x + radius, y + radius, out);
  }

  /** How many cells a box spans — the cost of querying it. */
  cellsSpanned(minX: number, minY: number, maxX: number, maxY: number): number {
    return (
      (this.cellOf(maxX) - this.cellOf(minX) + 1) *
      (this.cellOf(maxY) - this.cellOf(minY) + 1)
    );
  }
}
