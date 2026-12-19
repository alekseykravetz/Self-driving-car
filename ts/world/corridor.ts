import { Point } from '../math/primitives/point.js';
import { Segment } from '../math/primitives/segment.js';
import { Envelope } from '../math/primitives/envelope.js';
import { Polygon } from '../math/primitives/polygon.js';
import { distance, add, scale } from '../math/utils.js';
import type { XY } from '../math/serialization.js';
import { toXY } from '../math/serialization.js';
import { drawSegment } from '../rendering/segmentRenderer.js';

export interface CorridorBuildOptions {
  /** Leave the start edge open (no cap), so cars can pass through it. */
  openStart?: boolean;
  /** Leave the end edge open (no cap), so cars can pass through it. */
  openEnd?: boolean;
  /**
   * Extend the last skeleton segment outward before building borders so the
   * closing cap sits beyond the target point (used by the race game so the
   * finish line is reachable). Independent of `openEnd`.
   */
  extendEnd?: boolean;
}

export interface CorridorDrawOptions {
  color?: string;
  width?: number;
}

/** A saved corridor: exactly what `Corridor.toJSON()` writes. */
export interface CorridorInfo {
  skeleton: { p1: XY; p2: XY }[];
  borders: { p1: XY; p2: XY }[];
  openStart?: boolean;
  openEnd?: boolean;
}

/** A corridor segment as saved: endpoints only (all `Corridor.load` reads). */
const segmentEnds = (segment: Segment): { p1: XY; p2: XY } => ({
  p1: toXY(segment.p1),
  p2: toXY(segment.p2),
});

/**
 * Removes the rounded end-cap border segments around `point`. The cap of a
 * corridor envelope is an arc whose points all sit at `radius` from the
 * skeleton endpoint, so a cap segment is one whose BOTH endpoints fall within
 * `radius` of that point. Side borders keep one endpoint further along the
 * path and are therefore preserved.
 */
function removeCorridorCap(
  borders: Segment[],
  point: Point,
  radius: number,
): Segment[] {
  const threshold = radius + 1;
  return borders.filter((seg) => {
    const d1 = distance(seg.p1, point);
    const d2 = distance(seg.p2, point);
    return !(d1 <= threshold && d2 <= threshold);
  });
}

/**
 * A drivable path through the road network. Holds the collision `borders`
 * (outer walls) and the `skeleton` (center-line used for progress tracking and
 * mini-maps). Corridors can be authored in the world editor (saved with the
 * world) or built on the fly by the race game and training simulator.
 *
 * Open edges let several corridors join into a longer path on big maps.
 */
export class Corridor {
  borders: Segment[];
  skeleton: Segment[];
  openStart: boolean;
  openEnd: boolean;

  constructor(
    skeleton: Segment[],
    borders: Segment[],
    openStart: boolean = false,
    openEnd: boolean = false,
  ) {
    this.skeleton = skeleton;
    this.borders = borders;
    this.openStart = openStart;
    this.openEnd = openEnd;
  }

  /**
   * Builds a corridor's borders from a center-line `skeleton` by unioning road
   * envelopes along it, then optionally opening the start/end caps.
   */
  static fromPath(
    skeleton: Segment[],
    roadWidth: number,
    roadRoundness: number,
    options: CorridorBuildOptions = {},
  ): Corridor {
    const { openStart = false, openEnd = false, extendEnd = false } = options;

    const envSegments = [...skeleton];
    if (extendEnd && envSegments.length > 0) {
      const lastSeg = envSegments[envSegments.length - 1];
      const lastSegDir = lastSeg.directionVector();
      envSegments.push(
        new Segment(
          lastSeg.p2,
          add(lastSeg.p2, scale(lastSegDir, roadWidth * 2)),
        ),
      );
    }

    const tempEnvelopes = envSegments.map(
      (s) => new Envelope(s, roadWidth, roadRoundness),
    );
    let borders = Polygon.union(tempEnvelopes.map((e) => e.polygon));

    if (skeleton.length > 0) {
      const radius = roadWidth / 2;
      if (openStart) {
        borders = removeCorridorCap(borders, skeleton[0].p1, radius);
      }
      if (openEnd) {
        borders = removeCorridorCap(
          borders,
          skeleton[skeleton.length - 1].p2,
          radius,
        );
      }
    }

    return new Corridor([...skeleton], borders, openStart, openEnd);
  }

  /** Reconstructs a corridor from its saved (plain-object) form. */
  static load(info: Corridor | CorridorInfo): Corridor {
    const toSegment = (s: { p1: XY; p2: XY }): Segment =>
      new Segment(new Point(s.p1.x, s.p1.y), new Point(s.p2.x, s.p2.y));
    const savedSkeleton: readonly { p1: XY; p2: XY }[] = info.skeleton;
    const savedBorders: readonly { p1: XY; p2: XY }[] = info.borders;
    return new Corridor(
      savedSkeleton.map(toSegment),
      savedBorders.map(toSegment),
      info.openStart ?? false,
      info.openEnd ?? false,
    );
  }

  /**
   * The saved form. The borders are saved, not rebuilt on load: they depend
   * on the road width, roundness and end extension the corridor was built
   * with, none of which the corridor keeps.
   */
  toJSON(): CorridorInfo {
    return {
      skeleton: this.skeleton.map(segmentEnds),
      borders: this.borders.map(segmentEnds),
      openStart: this.openStart,
      openEnd: this.openEnd,
    };
  }

  /** Draws the corridor walls. Single source of truth for corridor styling. */
  draw(ctx: CanvasRenderingContext2D, options: CorridorDrawOptions = {}): void {
    const { color = 'red', width = 4 } = options;
    for (const seg of this.borders) {
      drawSegment(ctx, seg, { color, width });
    }
  }
}
