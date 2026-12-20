import { carAngleFromDirection } from '../math/direction.js';
import { Start } from './markings/start.js';
import type { IWorld } from './types.js';

/** Where a car (and the camera behind it) starts: position and heading. */
export interface StartInfo {
  x: number;
  y: number;
  angle: number;
}

/** Start used when there is no world, or it has no Start marking. */
const FALLBACK_START = { x: 100, y: 100 };

/**
 * The start pose of a world: its first `Start` marking (position, and a
 * heading along the marking's travel direction), or the fallback point facing
 * up. `null` (no world loaded yet) gives the fallback too.
 */
export function getWorldStartInfo(
  world: Pick<IWorld, 'markings'> | null | undefined,
): StartInfo {
  const start = world?.markings.find((m): m is Start => m instanceof Start);
  if (!start) return { ...FALLBACK_START, angle: 0 };
  return {
    x: start.center.x,
    y: start.center.y,
    angle: carAngleFromDirection(start.directionVector),
  };
}
