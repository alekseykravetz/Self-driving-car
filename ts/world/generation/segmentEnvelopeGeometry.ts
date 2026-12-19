/**
 * Per-segment road and envelope widths. Lives in its own module so both
 * worldGenerator.ts and buildingGenerator.ts can use it without importing each
 * other (that pair used to form the project's only runtime import cycle).
 */

import type { Segment } from '../../math/primitives/segment.js';
import { LANE_WIDTH_PX, PARKING_LANE_WIDTH_PX } from '../../math/worldUnits.js';

/** Driving width of a segment: lane count (default 2) × lane width. */
function getSegmentRoadWidth(segment: Segment): number {
  return (segment.lanes ?? 2) * LANE_WIDTH_PX;
}

/**
 * Collision/asphalt envelope geometry for a segment, accounting for parking
 * lanes. Parking on a side adds one `PARKING_LANE_WIDTH_PX` to that side. Since
 * the envelope band is symmetric, one-sided parking is represented by widening
 * the band AND shifting it toward the parking side (`lateralOffset`), so the
 * driving lanes stay put and the collision border sits past the parking lane.
 *   - both sides  → width += 2P, offset 0
 *   - right only  → width += P,  offset +P/2 (perpendicular = right of p1→p2)
 *   - left only   → width += P,  offset −P/2
 */
export function getSegmentEnvelopeGeometry(segment: Segment): {
  width: number;
  offset: number;
} {
  const driving = getSegmentRoadWidth(segment);
  const right = segment.parkingRight ? 1 : 0;
  const left = segment.parkingLeft ? 1 : 0;
  const width = driving + (right + left) * PARKING_LANE_WIDTH_PX;
  const offset = ((right - left) * PARKING_LANE_WIDTH_PX) / 2;
  return { width, offset };
}
