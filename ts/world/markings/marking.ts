import { Point } from '../../math/primitives/point.js';
import { Segment } from '../../math/primitives/segment.js';
import { Envelope } from '../../math/primitives/envelope.js';
import type { Polygon } from '../../math/primitives/polygon.js';
import type { Graph } from '../../math/graph/graph.js';
import type { XY } from '../../math/serialization.js';
import { toXY } from '../../math/serialization.js';
import {
  translate,
  angle,
  lerp2D,
  perpendicular,
  dot,
  subtract,
  scale,
  add,
  getNearestSegment,
} from '../../math/utils.js';
import { LANE_WIDTH_PX } from '../../math/worldUnits.js';
import { drawPolygon } from '../../rendering/polygonRenderer.js';

export type MarkingType =
  | 'marking'
  | 'crossing'
  | 'parking'
  | 'light'
  | 'start'
  | 'stop'
  | 'yield'
  | 'target';

/**
 * Graph-relative anchor for a marking. Stores the authored road segment's
 * endpoints (to re-link after load) plus the marking's position along that
 * segment (`offset`, 0..1) and signed perpendicular distance from it
 * (`lateral`). This lets markings follow the road when the graph is edited.
 */
export interface MarkingAnchor {
  p1: Point;
  p2: Point;
  offset: number;
  lateral: number;
  // True when the marking faces OPPOSITE to the anchored segment's
  // directionVector (p1→p2). Preserves the authored orientation across
  // reanchoring; absent on legacy saves (treated as false = faces with p1→p2).
  flipped?: boolean;
}

/** A saved anchor: `MarkingAnchor` with its points as bare positions. */
export interface MarkingAnchorInfo {
  p1: XY;
  p2: XY;
  offset: number;
  lateral: number;
  flipped?: boolean;
}

/**
 * A saved marking: exactly what `Marking.toJSON()` writes and `loadMarking`
 * (plus the `WORLD_MIGRATIONS` steps) reads. Everything else on a live marking
 * is rebuilt from these fields.
 */
export interface MarkingInfo {
  type: string;
  center: XY;
  directionVector: XY;
  width: number;
  height: number;
  anchor?: MarkingAnchorInfo;
}

/** A road runs the way of a marking within 45 degrees. */
const ALIGNED_COSINE = Math.SQRT1_2;

/** Finds the graph segment matching a saved anchor (same endpoint order). */
function findAnchorSegment(
  graph: Graph,
  anchor: MarkingAnchor,
): Segment | undefined {
  return graph.segments.find(
    (s) => s.p1.equals(anchor.p1) && s.p2.equals(anchor.p2),
  );
}

export class Marking {
  // Core properties defining the marking
  center: Point;
  directionVector: Point;
  readonly width: number;
  readonly height: number; // Height used for the support segment length

  // Generated geometry
  support: Segment; // The centerline segment
  polygon: Polygon; // The bounding polygon

  // Graph-relative anchor (serialized). Absent on legacy saves.
  anchor?: MarkingAnchor;
  // Live reference to the anchored graph segment (NOT serialized: # private).
  #anchorSegment?: Segment;

  // Type identifier - subclasses should override this
  type: MarkingType | string = 'marking'; // Allow known types or other strings

  /**
   * Base class for road markings.
   * @param center The center point of the marking.
   * @param directionVector A vector indicating the marking's orientation along the road.
   * @param width The width of the marking (usually related to road width).
   * @param height The length of the marking along the road direction.
   */
  constructor(
    center: Point,
    directionVector: Point,
    width: number,
    height: number,
  ) {
    this.center = center;
    this.directionVector = directionVector;
    this.width = width;
    this.height = height;

    this.support = new Segment(
      translate(this.center, angle(this.directionVector), this.height / 2),
      translate(this.center, angle(this.directionVector), -this.height / 2),
    );
    this.polygon = new Envelope(this.support, this.width, 0).polygon!;
  }

  /**
   * Computes and stores a graph-relative anchor from the marking's current
   * position, binding it to the road it stands on. Called when a marking is
   * placed in the editor so it can later follow road edits.
   */
  setAnchor(graph: Graph): void {
    const seg = this.#roadBelow(graph.segments);
    if (!seg) return;
    this.#anchorSegment = seg;
    const proj = seg.projectPoint(this.center);
    const offset = Math.max(0, Math.min(1, proj.offset));
    const along = lerp2D(seg.p1, seg.p2, offset);
    const normal = perpendicular(seg.directionVector());
    const lateral = dot(subtract(this.center, along), normal);
    // Record whether the marking faces against the segment direction so the
    // authored orientation survives reanchoring (reanchor would otherwise force
    // every marking to face p1→p2, discarding intentional flips).
    const flipped = dot(this.directionVector, seg.directionVector()) < 0;
    this.anchor = {
      p1: new Point(seg.p1.x, seg.p1.y),
      p2: new Point(seg.p2.x, seg.p2.y),
      offset,
      lateral,
      flipped,
    };
  }

  /**
   * The nearest road. In a junction that may be the crossing one, and
   * `reanchor` would turn the marking along it: a road that runs the way of the
   * marking goes first, if the marking stands on it.
   */
  #roadBelow(segments: Segment[]): Segment | null {
    const isAligned = (segment: Segment): boolean =>
      Math.abs(dot(segment.directionVector(), this.directionVector)) >
      ALIGNED_COSINE;
    const nearest = getNearestSegment(this.center, segments);
    if (!nearest || isAligned(nearest)) return nearest;
    const own = getNearestSegment(this.center, segments.filter(isAligned));
    const isOnIt =
      own &&
      own.distanceToPoint(this.center) <=
        ((own.lanes ?? 2) * LANE_WIDTH_PX) / 2;
    return isOnIt ? own : nearest;
  }

  /**
   * Recomputes the marking's absolute position from its anchor against the
   * current graph. No-op when there is no anchor (legacy markings keep their
   * absolute position) or the anchored segment was deleted.
   */
  reanchor(graph: Graph): void {
    if (!this.anchor) return;
    let seg = this.#anchorSegment;
    if (!seg || !graph.segments.includes(seg)) {
      seg = findAnchorSegment(graph, this.anchor);
      if (!seg) return; // anchored road gone — keep last absolute position
      this.#anchorSegment = seg;
    }

    const along = lerp2D(seg.p1, seg.p2, this.anchor.offset);
    const normal = perpendicular(seg.directionVector());
    this.center = add(along, scale(normal, this.anchor.lateral));
    // Restore the authored orientation: face against the segment when the anchor
    // recorded a flip, otherwise with it. Preserves per-lane / OSM facing.
    const segDir = seg.directionVector();
    this.directionVector = this.anchor.flipped
      ? new Point(-segDir.x, -segDir.y)
      : segDir;
    this.anchor.p1 = new Point(seg.p1.x, seg.p1.y);
    this.anchor.p2 = new Point(seg.p2.x, seg.p2.y);
    this.rebuildGeometry();
  }

  /**
   * The saved form: type, placement, size and the graph anchor. Derived
   * geometry (support segment, polygon, borders), light state and sprites are
   * rebuilt on load and never written. A subclass overrides this only to
   * persist something extra — and `loadMarking` must then read it back.
   */
  toJSON(): MarkingInfo {
    const info: MarkingInfo = {
      type: this.type,
      center: toXY(this.center),
      directionVector: toXY(this.directionVector),
      width: this.width,
      height: this.height,
    };
    if (this.anchor) {
      const { p1, p2, offset, lateral, flipped } = this.anchor;
      info.anchor = { p1: toXY(p1), p2: toXY(p2), offset, lateral };
      // Absent on legacy anchors; stays absent rather than becoming `false`.
      if (flipped !== undefined) info.anchor.flipped = flipped;
    }
    return info;
  }

  /**
   * Rebuilds the support segment and bounding polygon from the current
   * center/direction. Subclasses override to also refresh their derived
   * geometry (e.g. border segments).
   */
  protected rebuildGeometry(): void {
    this.support = new Segment(
      translate(this.center, angle(this.directionVector), this.height / 2),
      translate(this.center, angle(this.directionVector), -this.height / 2),
    );
    this.polygon = new Envelope(this.support, this.width, 0).polygon!;
  }

  /**
   * Draws the base representation of the marking (its bounding polygon).
   * Subclasses should override this method to draw their specific visuals.
   * @param ctx The canvas rendering context.
   */
  draw(ctx: CanvasRenderingContext2D): void {
    drawPolygon(ctx, this.polygon);
  }
}
