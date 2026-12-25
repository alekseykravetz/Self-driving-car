/**
 * How a driver of the traffic flow uses the pedals: the Intelligent Driver
 * Model (Treiber), in metres and seconds. It speeds up towards the wanted
 * speed and keeps a gap that grows with speed; jams, stop waves and the
 * capacity of a lane follow from that.
 */

/** Pull-away acceleration (m/s²). */
export const ACCELERATION = 1.5;
/** Braking a driver plans for (m/s²). */
export const COMFORTABLE_BRAKING = 2;
/** The most the tyres give (m/s²). */
export const EMERGENCY_BRAKING = 8;
/** Bumper-to-bumper gap in a standing queue (m). */
export const STANDSTILL_GAP = 2;
/** Time gap to the car ahead (s). City drivers keep 1.1 to 1.5. */
const TIME_GAP = 1.2;

const GAP_BRAKING_FACTOR = 2 * Math.sqrt(ACCELERATION * COMFORTABLE_BRAKING);

/**
 * Acceleration (m/s²) for one instant.
 *
 * @param speed - Own speed (m/s).
 * @param wantedSpeed - Speed on an empty road here (m/s).
 * @param gap - Metres to the rear of the car ahead; `Infinity` = none.
 * @param leaderSpeed - Speed of that car (m/s).
 */
export function followingAcceleration(
  speed: number,
  wantedSpeed: number,
  gap: number,
  leaderSpeed: number,
): number {
  let acceleration: number;
  if (speed <= wantedSpeed) {
    const ratio = speed / wantedSpeed;
    acceleration = ACCELERATION * (1 - ratio * ratio * ratio * ratio);
  } else {
    // Too fast for this road: ease off, no harder than a planned braking.
    const ratio = wantedSpeed / speed;
    acceleration = -COMFORTABLE_BRAKING * (1 - ratio * ratio * ratio * ratio);
  }
  if (gap < Infinity) {
    const wantedGap =
      STANDSTILL_GAP +
      Math.max(
        0,
        speed * TIME_GAP + (speed * (speed - leaderSpeed)) / GAP_BRAKING_FACTOR,
      );
    const closeness = wantedGap / Math.max(gap, 0.1);
    acceleration -= ACCELERATION * closeness * closeness;
  }
  return Math.max(acceleration, -EMERGENCY_BRAKING);
}

/** Metres needed to slow from one speed to another without hurry. */
export function brakingDistance(from: number, to = 0): number {
  return Math.max(0, (from * from - to * to) / (2 * COMFORTABLE_BRAKING));
}

/**
 * Acceleration (m/s²) that brings a car down to `to` within `distance`;
 * `Infinity` while it is too early to brake.
 */
export function approachAcceleration(
  speed: number,
  to: number,
  distance: number,
): number {
  if (brakingDistance(speed, to) < distance) return Infinity;
  const needed = (speed * speed - to * to) / (2 * Math.max(distance, 0.1));
  return speed > to ? -Math.min(needed, EMERGENCY_BRAKING) : Infinity;
}
