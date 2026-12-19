import { MarkingEditor } from './markingEditor.js';
import type { World } from '../world.js';
import type { EditorViewport } from '../types.js';
import type { Point } from '../../math/primitives/point.js';
import { Yield } from '../markings/yield.js';

export class YieldEditor extends MarkingEditor {
  /**
   * Editor for creating Yield markings.
   * Targets lane guide segments.
   */
  constructor(viewport: EditorViewport, world: World) {
    // Call base constructor, passing lane guides as targets
    super(viewport, world, world.laneGuides);
  }

  /**
   * Creates a new Yield marking instance.
   * @param center The center point of the yield marking.
   * @param directionVector The orientation vector (along the road).
   * @returns A new Yield instance.
   */
  override createMarking(center: Point, directionVector: Point): Yield {
    return new Yield(
      center,
      directionVector,
      this.world.roadWidth / 2, // Width of the yield marking
      this.world.roadWidth / 2, // Height/length of the yield marking
    );
  }
}
