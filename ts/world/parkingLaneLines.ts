import type { Point } from '../math/primitives/point.js';
import type { Segment } from '../math/primitives/segment.js';
import {
  add,
  dot,
  lerp2D,
  normalize,
  perpendicular,
  scale,
  subtract,
} from '../math/utils.js';
import { LANE_WIDTH_PX, PARKING_LANE_WIDTH_PX } from '../math/worldUnits.js';
import { getSegmentEnvelopeGeometry } from './generation/segmentEnvelopeGeometry.js';

/** Shortest parking bay along the road (world px); bays stretch to fit. */
const PARKING_BAY_LENGTH_PX = LANE_WIDTH_PX * 1.5;

/** Width (world px) of the painted lines of a parking lane. */
export const PARKING_LINE_WIDTH_PX = 2;

/** One painted line: its two ends. */
type PaintedLine = readonly [Point, Point];

/** A trimmed lane shorter than this has no room for a car and is not painted. */
const MIN_TRIMMED_LANE_PX = PARKING_BAY_LENGTH_PX / 2;

/** Trims below this (world px) are rounding noise of a straight continuation. */
const TRIM_EPSILON_PX = 0.01;

const pointKey = (p: Point): string => `${p.x},${p.y}`;

/**
 * How far from `node` a line parallel to a road still runs over `other`, a road
 * that meets it there. The line starts at `node + start` and goes along the
 * unit vector `out`, away from the node. 0 when it never touches `other`.
 */
function overlapLength(
  node: Point,
  out: Point,
  start: Point,
  other: Segment,
): number {
  const otherDir = normalize(other.directionVector());
  const right = perpendicular(otherDir);
  const away = other.p1.equals(node) ? otherDir : scale(otherDir, -1);
  const { width, offset } = getSegmentEnvelopeGeometry(other);

  // The points at distance d with: d >= 0, not behind the node, and between
  // the two borders of `other`. Each condition is `base + slope * d >= 0`.
  const across = dot(start, right) - offset;
  const slope = dot(out, right);
  let from = 0;
  let to = Infinity;
  for (const [base, k] of [
    [dot(start, away), dot(out, away)],
    [width / 2 + across, slope],
    [width / 2 - across, -slope],
  ]) {
    if (Math.abs(k) < 1e-9) {
      if (base < 0) return 0;
    } else if (k > 0) {
      from = Math.max(from, -base / k);
    } else {
      to = Math.min(to, -base / k);
    }
  }
  return to > from && to > TRIM_EPSILON_PX ? to : 0;
}

/**
 * The painted lines of a segment's parking lane(s), shared by the top view and
 * the 3D camera: on each tagged side (`parkingRight` / `parkingLeft`), one line
 * along the edge of the driving lanes, then the ticks that divide the lane into
 * equal bays. The kerb side is the road border, so it has no line here.
 *
 * The lane stops where it would run over a road that meets the segment at an
 * end: `atP1` / `atP2` are the segments that share that end (`seg` itself is
 * skipped), so no bay is painted across a junction.
 */
export function parkingLaneLines(
  seg: Segment,
  atP1: readonly Segment[] = [],
  atP2: readonly Segment[] = [],
): PaintedLine[] {
  const lines: PaintedLine[] = [];
  const sides: number[] = [];
  if (seg.parkingRight) sides.push(1); // +perp = right of p1→p2
  if (seg.parkingLeft) sides.push(-1);
  const length = seg.length();
  if (sides.length === 0 || length === 0) return lines;

  const laneCount = seg.lanes ?? (seg.oneWay ? 1 : 2);
  const innerHalf = (laneCount * LANE_WIDTH_PX) / 2;
  const outerHalf = innerHalf + PARKING_LANE_WIDTH_PX;
  const dir = normalize(subtract(seg.p2, seg.p1));
  const perp = perpendicular(dir);

  for (const side of sides) {
    const inner = scale(perp, innerHalf * side);
    const outer = scale(perp, outerHalf * side);
    const trimAt = (node: Point, out: Point, others: readonly Segment[]) => {
      let trim = 0;
      for (const other of others) {
        if (other === seg || other.length() === 0) continue;
        trim = Math.max(
          trim,
          overlapLength(node, out, inner, other),
          overlapLength(node, out, outer, other),
        );
      }
      return trim;
    };
    const trim1 = trimAt(seg.p1, dir, atP1);
    const trim2 = trimAt(seg.p2, scale(dir, -1), atP2);
    const left = length - trim1 - trim2;
    if (trim1 + trim2 > 0 && left < MIN_TRIMMED_LANE_PX) continue;

    const from = add(seg.p1, scale(dir, trim1));
    const to = add(seg.p2, scale(dir, -trim2));
    const bays = Math.max(1, Math.floor(left / PARKING_BAY_LENGTH_PX));
    lines.push([add(from, inner), add(to, inner)]);
    for (let i = 0; i <= bays; i++) {
      const along = lerp2D(from, to, i / bays);
      lines.push([add(along, inner), add(along, outer)]);
    }
  }
  return lines;
}

/**
 * The parking lines of a road graph, computed once per segment and graph
 * revision: a frame neither looks for neighbours nor repeats the geometry.
 */
export class ParkingLaneCache {
  #revision = -1;
  #count = -1;
  #source: readonly Segment[] | null = null;
  #byEnd = new Map<string, Segment[]>();
  #lines = new Map<Segment, PaintedLine[]>();

  linesOf(
    seg: Segment,
    segments: readonly Segment[],
    revision: number,
  ): readonly PaintedLine[] {
    if (
      this.#source !== segments ||
      this.#count !== segments.length ||
      this.#revision !== revision
    ) {
      this.#source = segments;
      this.#count = segments.length;
      this.#revision = revision;
      this.#lines.clear();
      this.#indexEnds(segments);
    }
    let lines = this.#lines.get(seg);
    if (!lines) {
      lines = parkingLaneLines(
        seg,
        this.#byEnd.get(pointKey(seg.p1)),
        this.#byEnd.get(pointKey(seg.p2)),
      );
      this.#lines.set(seg, lines);
    }
    return lines;
  }

  #indexEnds(segments: readonly Segment[]): void {
    this.#byEnd.clear();
    for (const seg of segments) {
      for (const end of [seg.p1, seg.p2]) {
        const key = pointKey(end);
        const list = this.#byEnd.get(key);
        if (list) list.push(seg);
        else this.#byEnd.set(key, [seg]);
      }
    }
  }
}
