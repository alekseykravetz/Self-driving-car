import { Marking } from './marking.js';
import type { Point } from '../../math/primitives/point.js';
import type { Segment } from '../../math/primitives/segment.js';
import { drawSegment } from '../../rendering/segmentRenderer.js';
import { drawRotationFromDirection } from '../../math/direction.js';

export class Yield extends Marking {
  override type: string = 'yield';
  border: Segment;
  constructor(
    center: Point,
    directionVector: Point,
    width: number,
    height: number,
  ) {
    super(center, directionVector, width, height);

    this.border = this.polygon.segments[2];
  }

  protected override rebuildGeometry(): void {
    super.rebuildGeometry();
    this.border = this.polygon.segments[2];
  }

  override draw(ctx: CanvasRenderingContext2D) {
    drawSegment(ctx, this.border, { width: 5, color: 'white' });
    ctx.save();
    ctx.translate(this.center.x, this.center.y);
    ctx.rotate(drawRotationFromDirection(this.directionVector));
    ctx.scale(1, 3);

    ctx.beginPath();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'white';
    ctx.font = 'bold ' + this.height * 0.3 + 'px Arial';
    ctx.fillText('YIELD', 0, 1);

    ctx.restore();
  }
}
