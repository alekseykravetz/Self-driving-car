import { Segment } from '../math/primitives/segment.js';
import { Point } from '../math/primitives/point.js';
import { drawSegment } from '../rendering/segmentRenderer.js';
import { add, scale, normalize } from '../math/utils.js';
import { LANE_WIDTH_PX } from '../math/worldUnits.js';
import type { VisibleWorldRect } from '../math/primitives/rect.js';
import { PARKING_LINE_WIDTH_PX } from './parkingLaneLines.js';
import { segmentInView } from './worldViewCulling.js';

/**
 * Renders per-segment road markings for a {@link World}: lane dividers /
 * one-way dashed centers, and parking lanes divided into bays (from segment
 * metadata). Mirrors the `WorldSignageRenderer` collaborator pattern.
 */
export class WorldRoadMarkingsRenderer {
  /** Draws one-way arrows, hard-separation center lines, and dashed dividers. */
  drawLaneMarkings(
    ctx: CanvasRenderingContext2D,
    segments: readonly Segment[],
    screenBounds?: VisibleWorldRect,
  ): void {
    for (const seg of segments) {
      if (seg.laneMarkings === false) continue;
      if (screenBounds && !segmentInView(seg, screenBounds)) continue;
      const laneCount = seg.lanes ?? (seg.oneWay ? 1 : 2);
      const roadWidth = laneCount * LANE_WIDTH_PX;

      if (laneCount > 2) {
        this.#drawMultiLaneDividers(ctx, seg, laneCount, roadWidth);
      } else {
        this.#drawSimpleLaneMarkings(ctx, seg, laneCount);
      }
    }
  }

  /**
   * Draws each segment's parking lane(s) as real road paint: a solid line along
   * the driving lanes and ticks between the bays, the same lines as in 3D.
   * `linesOf` gives a segment's lines (`World.parkingLinesOf`). Every line goes
   * into one path, stroked once.
   */
  drawParkingLanes(
    ctx: CanvasRenderingContext2D,
    segments: readonly Segment[],
    linesOf: (seg: Segment) => readonly (readonly [Point, Point])[],
    screenBounds?: VisibleWorldRect,
  ): void {
    let hasLines = false;
    for (const seg of segments) {
      if (!seg.parkingRight && !seg.parkingLeft) continue;
      if (screenBounds && !segmentInView(seg, screenBounds)) continue;
      if (!hasLines) {
        ctx.beginPath();
        hasLines = true;
      }
      for (const [from, to] of linesOf(seg)) {
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
      }
    }
    if (!hasLines) return;
    ctx.lineWidth = PARKING_LINE_WIDTH_PX;
    ctx.strokeStyle = 'white';
    ctx.lineCap = 'butt';
    ctx.setLineDash([]);
    ctx.stroke();
  }

  #drawSimpleLaneMarkings(
    ctx: CanvasRenderingContext2D,
    seg: Segment,
    laneCount: number,
  ): void {
    // Single-lane roads have no center line to draw.
    if (laneCount <= 1) {
      return;
    }

    if (seg.oneWay) {
      // For 2+ lane one-way roads, draw a dashed center divider between lanes
      if (laneCount >= 2) {
        drawSegment(ctx, seg, { color: 'white', width: 3, dash: [10, 20] });
      }
    } else if (seg.separated) {
      drawSegment(ctx, seg, { color: 'white', width: 4 });
    } else {
      drawSegment(ctx, seg, { color: 'white', width: 4, dash: [15, 25] });
    }
  }

  #drawMultiLaneDividers(
    ctx: CanvasRenderingContext2D,
    seg: Segment,
    laneCount: number,
    roadWidth: number,
  ): void {
    const dir = seg.directionVector();
    const perpDir = normalize(new Point(-dir.y, dir.x));
    const laneWidth = roadWidth / laneCount;

    for (let i = 0; i < laneCount - 1; i++) {
      const offset = (i + 1 - laneCount / 2) * laneWidth;
      if (Math.abs(offset) >= roadWidth / 2 - 1) continue;
      const distFromCenter = Math.abs(offset);
      const isCenterDivider = distFromCenter < laneWidth * 0.6;
      const p1 = add(seg.p1, scale(perpDir, offset));
      const p2 = add(seg.p2, scale(perpDir, offset));
      const dividerSeg = new Segment(p1, p2);

      if (seg.oneWay) {
        drawSegment(ctx, dividerSeg, {
          color: 'white',
          width: 2,
          dash: [8, 16],
        });
      } else if (seg.separated && isCenterDivider) {
        drawSegment(ctx, dividerSeg, { color: 'white', width: 4 });
      } else if (isCenterDivider) {
        drawSegment(ctx, dividerSeg, {
          color: 'white',
          width: 4,
          dash: [15, 25],
        });
      } else {
        drawSegment(ctx, dividerSeg, {
          color: 'white',
          width: 2,
          dash: [8, 16],
        });
      }
    }
  }
}
