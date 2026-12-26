import { streetNameOf } from '../../world/signageLanguage.js';
import type { RoadLink } from '../../world/traffic/roadNetwork.js';

/** What a road is called: its street name, or else its number. */
export function roadNameOf({ segments }: RoadLink): string | undefined {
  return segments
    .map((segment) => streetNameOf(segment) ?? segment.ref)
    .find((name) => name);
}
