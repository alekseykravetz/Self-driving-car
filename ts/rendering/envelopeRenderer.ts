import type { Envelope } from '../math/primitives/envelope.js';
import type { PolygonDrawOptions } from './polygonRenderer.js';
import { drawPolygon } from './polygonRenderer.js';

export function drawEnvelope(
  ctx: CanvasRenderingContext2D,
  envelope: Envelope,
  options?: PolygonDrawOptions,
): void {
  drawPolygon(ctx, envelope.polygon, options);
}
