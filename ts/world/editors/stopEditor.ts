import { MarkingEditor } from './markingEditor.js';
import type { World } from '../world.js';
import type { EditorViewport } from '../types.js';
import type { Point } from '../../math/primitives/point.js';
import { Stop } from '../markings/stop.js';

export class StopEditor extends MarkingEditor {
  /**
   * Editor for creating Stop markings.
   * Targets lane guide segments.
   */
  constructor(viewport: EditorViewport, world: World) {
    // Call base constructor, passing lane guides as targets
    super(viewport, world, world.laneGuides);
  }

  /**
   * Creates a new Stop marking instance.
   * @param center The center point of the stop line.
   * @param directionVector The orientation vector (along the road).
   * @returns A new Stop instance.
   */
  override createMarking(center: Point, directionVector: Point): Stop {
    return new Stop(
      center,
      directionVector,
      this.world.roadWidth / 2, // Width of the stop line
      this.world.roadWidth / 2, // Height/length (often small for stop lines, adjust if needed)
    );
  }
}
