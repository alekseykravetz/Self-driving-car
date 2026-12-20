/**
 * Uniform spatial hash grid for fast range queries over line segments.
 *
 * Segments are stored as `[Point, Point]` pairs (matching the road-border
 * representation used by the simulator). Each segment is rasterized into every
 * grid cell its bounding box overlaps, so a circular range query only needs to
 * inspect the cells covering the query radius instead of scanning all segments.
 *
 * Built for the city-scale traffic simulation: with thousands of border
 * segments and cars, the per-car border lookup drops from O(n) to roughly O(1)
 * (proportional to the segments near the car, not the whole map).
 */
import { CellIndex } from './cellIndex.js';
import type { Point } from './primitives/point.js';

export type GridSegment = [Point, Point];

export class SpatialHashGrid {
  readonly cellSize: number;
  #index: CellIndex;
  #segments: GridSegment[] = [];
  #ids: number[] = [];

  constructor(cellSize: number = 150) {
    this.cellSize = cellSize > 0 ? cellSize : 150;
    this.#index = new CellIndex(this.cellSize);
  }

  /** Removes all segments from the grid. */
  clear(): void {
    this.#index.clear();
    this.#segments = [];
  }

  /** Clears the grid and inserts every segment. */
  build(segments: GridSegment[]): void {
    this.clear();
    for (let i = 0; i < segments.length; i++) {
      this.insert(segments[i]);
    }
  }

  /** Inserts a single segment into every cell its bounding box overlaps. */
  insert(segment: GridSegment): void {
    const index = this.#segments.length;
    this.#segments.push(segment);
    const [p1, p2] = segment;
    this.#index.insertBounds(
      Math.min(p1.x, p2.x),
      Math.min(p1.y, p2.y),
      Math.max(p1.x, p2.x),
      Math.max(p1.y, p2.y),
      index,
    );
  }

  /**
   * Returns all unique segments stored in any cell overlapping the
   * axis-aligned square of half-width `radius` centered on (x, y).
   *
   * The square (rather than a circle) is intentional: it is a cheap superset
   * of the circular range, so callers that need exact distances still filter,
   * but no segment within `radius` is ever missed.
   *
   * Dedup is the cell index's per-query stamp, so a query allocates only its
   * result and never hashes — at city scale with thousands of cars this query
   * runs once per car per frame.
   */
  query(x: number, y: number, radius: number): GridSegment[] {
    const ids = this.#ids;
    ids.length = 0;
    this.#index.query(x, y, radius, ids);
    const segments = this.#segments;
    const result = new Array<GridSegment>(ids.length);
    for (let i = 0; i < ids.length; i++) result[i] = segments[ids[i]];
    return result;
  }
}
