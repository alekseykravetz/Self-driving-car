/**
 * Spatial hash grid for traffic-control polygons (stop lines / light housings).
 *
 * Mirrors {@link SpatialHashGrid}'s cell layout (150 px default) so a car can
 * query only the traffic controls within sensor range instead of scanning
 * every light on the map. Rebuilt only when world markings change — never per
 * frame — while the per-light `state` is read live at query time through the
 * `getState` accessor so the grid stays valid as lights cycle green/yellow/red.
 */
import { CellIndex } from './cellIndex.js';
import type { Point } from './primitives/point.js';

/**
 * A traffic-control polygon plus a live state accessor. Stored in the grid;
 * the accessor is invoked at query time so callers always see the current
 * `LightState` without rebuilding the grid every frame.
 */
export interface TrafficControlEntry {
  polygon: Point[];
  getState: () => TrafficControlState;
}

/** Traffic state shared by the perception layer and the encoding helper. */
export type TrafficControlState = 'green' | 'yellow' | 'red' | 'off';

/** Query result: a polygon paired with the light's current state. */
export interface TrafficControlHit {
  polygon: Point[];
  state: TrafficControlState;
}

export class TrafficControlGrid {
  readonly cellSize: number;
  #index: CellIndex;
  #entries: TrafficControlEntry[] = [];
  #ids: number[] = [];

  constructor(cellSize: number = 150) {
    this.cellSize = cellSize > 0 ? cellSize : 150;
    this.#index = new CellIndex(this.cellSize);
  }

  /** Removes all entries from the grid. */
  clear(): void {
    this.#index.clear();
    this.#entries = [];
  }

  /** Clears the grid and inserts every entry. */
  rebuild(entries: TrafficControlEntry[]): void {
    this.clear();
    for (let i = 0; i < entries.length; i++) {
      this.insert(entries[i]);
    }
  }

  /** Inserts a single entry into every cell its polygon's AABB overlaps. */
  insert(entry: TrafficControlEntry): void {
    const index = this.#entries.length;
    this.#entries.push(entry);

    const poly = entry.polygon;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    this.#index.insertBounds(minX, minY, maxX, maxY, index);
  }

  /**
   * Returns all unique traffic controls whose polygon overlaps the
   * axis-aligned square of half-width `radius` centered on (x, y), each paired
   * with its current light state. Dedup is the cell index's per-query stamp,
   * as in {@link SpatialHashGrid.query}.
   */
  query(x: number, y: number, radius: number): TrafficControlHit[] {
    const ids = this.#ids;
    ids.length = 0;
    this.#index.query(x, y, radius, ids);
    const entries = this.#entries;
    const result = new Array<TrafficControlHit>(ids.length);
    for (let i = 0; i < ids.length; i++) {
      const entry = entries[ids[i]];
      result[i] = { polygon: entry.polygon, state: entry.getState() };
    }
    return result;
  }
}
