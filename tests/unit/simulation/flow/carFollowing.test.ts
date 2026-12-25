import { describe, expect, it } from 'vitest';
import {
  ACCELERATION,
  approachAcceleration,
  brakingDistance,
  COMFORTABLE_BRAKING,
  EMERGENCY_BRAKING,
  followingAcceleration,
  STANDSTILL_GAP,
} from '../../../../ts/simulation/flow/carFollowing.js';

const CITY_SPEED = 50 / 3.6;

describe('followingAcceleration', () => {
  it('pulls away at full strength and settles at the wanted speed', () => {
    expect(followingAcceleration(0, CITY_SPEED, Infinity, 0)).toBe(
      ACCELERATION,
    );
    expect(followingAcceleration(CITY_SPEED, CITY_SPEED, Infinity, 0)).toBe(0);
  });

  it('eases off gently when the road becomes slower', () => {
    const braking = followingAcceleration(25, CITY_SPEED, Infinity, 0);
    expect(braking).toBeLessThan(0);
    expect(braking).toBeGreaterThanOrEqual(-COMFORTABLE_BRAKING);
  });

  it('stands still at the standstill gap', () => {
    expect(followingAcceleration(0, CITY_SPEED, STANDSTILL_GAP, 0)).toBeCloseTo(
      0,
    );
  });

  it('keeps a longer gap at a higher speed', () => {
    // The same 15 m are plenty at 5 m/s and too little at 13 m/s.
    expect(followingAcceleration(5, CITY_SPEED, 15, 5)).toBeGreaterThan(0);
    expect(followingAcceleration(13, CITY_SPEED, 15, 13)).toBeLessThan(0);
  });

  it('brakes harder for a standing car than for a moving one', () => {
    const forStanding = followingAcceleration(12, CITY_SPEED, 40, 0);
    const forMoving = followingAcceleration(12, CITY_SPEED, 40, 12);
    expect(forStanding).toBeLessThan(forMoving);
  });

  it('never brakes harder than the tyres allow, even without a gap', () => {
    for (const gap of [1, 0, -3]) {
      expect(followingAcceleration(20, CITY_SPEED, gap, 0)).toBe(
        -EMERGENCY_BRAKING,
      );
    }
  });
});

describe('braking for a slower road', () => {
  it('starts at the braking distance and brakes as planned', () => {
    const distance = brakingDistance(20, 8);
    expect(approachAcceleration(20, 8, distance + 1)).toBe(Infinity);
    expect(approachAcceleration(20, 8, distance)).toBeCloseTo(
      -COMFORTABLE_BRAKING,
    );
  });

  it('does not brake for a faster road, and never beyond the tyres', () => {
    expect(brakingDistance(8, 20)).toBe(0);
    expect(approachAcceleration(8, 20, 0)).toBe(Infinity);
    expect(approachAcceleration(20, 8, 0)).toBe(-EMERGENCY_BRAKING);
  });
});
