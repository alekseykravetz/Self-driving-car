import { CellIndex } from '../../math/cellIndex.js';

/**
 * Uniform spatial index mapping grid cells to owner ids (polygon or placed-tree
 * indices). Tree placement previously tested every candidate point against
 * *every* illegal polygon (buildings + road envelopes) with `distanceToPoint`,
 * which is O(candidates × polygons × edges) — on large imported OSM maps this
 * froze the browser for minutes. This index lets each candidate inspect only
 * the owners whose bounding box lands in nearby cells.
 *
 * It is the shared {@link CellIndex} under the name the generators use:
 * `insertBounds(minX, minY, maxX, maxY, id)`, `insertPoint(x, y, id)` and
 * `query(x, y, radius)` → unique owner ids in any cell within the square of
 * half-width `radius`, in cell-visit order.
 */
export class OwnerGrid extends CellIndex {}
