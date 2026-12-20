// @vitest-environment jsdom
/**
 * `Car` reads a `ControlSource` (roadmap item 39, finding E3): it never names
 * the phone or webcam controls, so only the race page loads them, and a car
 * is built — and steered — without a DOM-bound class or an `Image`.
 */
import { describe, expect, it } from 'vitest';
import { readTsSources } from '../../../../scripts/sources.mjs';
import { Car } from '../../../../ts/car/car.js';
import { STEERING_SPEED } from '../../../../ts/car/config.js';
import { CameraControls } from '../../../../ts/car/controls/cameraControls.js';
import type { ControlSource } from '../../../../ts/car/controls/controlSource.js';
import { Controls } from '../../../../ts/car/controls/controls.js';
import { PhoneControls } from '../../../../ts/car/controls/phoneControls.js';

/** A source a page could assign: drives forward, steers as told. */
function source(overrides: Partial<ControlSource> = {}): ControlSource {
  return {
    forward: true,
    reverse: false,
    left: false,
    right: false,
    analogSteering: () => null,
    ...overrides,
  };
}

/** A car already rolling forward (steering needs speed), with `controls`. */
function rollingCar(controls: ControlSource): Car {
  const car = new Car({ x: 0, y: 0, controlType: 'DUMMY' });
  car.controls = controls;
  car.update([], [], []);
  return car;
}

/** How far one more step turns the car. */
function turnOfOneStep(car: Car): number {
  const before = car.angle;
  car.update([], [], []);
  return car.angle - before;
}

describe('Car steering from a ControlSource', () => {
  it('an analog source turns the car by its tilt', () => {
    const car = rollingCar(source({ analogSteering: () => 0.5 }));
    expect(turnOfOneStep(car)).toBeCloseTo(-0.5 * STEERING_SPEED, 12);
  });

  it('a negative tilt turns the other way', () => {
    const car = rollingCar(source({ analogSteering: () => -0.25 }));
    expect(turnOfOneStep(car)).toBeCloseTo(0.25 * STEERING_SPEED, 12);
  });

  it('an analog source ignores left / right', () => {
    const car = rollingCar(source({ left: true, analogSteering: () => 0.5 }));
    expect(turnOfOneStep(car)).toBeCloseTo(-0.5 * STEERING_SPEED, 12);
  });

  it('a tilt of exactly 0 from an analog source holds the heading', () => {
    const car = rollingCar(source({ left: true, analogSteering: () => 0 }));
    expect(turnOfOneStep(car)).toBe(0);
  });

  it('a digital source (null) steers with left and right', () => {
    const left = rollingCar(source({ left: true }));
    expect(turnOfOneStep(left)).toBeCloseTo(STEERING_SPEED, 12);

    const right = rollingCar(source({ right: true }));
    expect(turnOfOneStep(right)).toBeCloseTo(-STEERING_SPEED, 12);
  });

  it('a digital source with no key held goes straight', () => {
    expect(turnOfOneStep(rollingCar(source()))).toBe(0);
  });

  it('reads forward / reverse from the source', () => {
    const car = new Car({ x: 0, y: 0, controlType: 'DUMMY' });
    car.controls = source({ forward: false, reverse: true });
    car.update([], [], []);
    expect(car.speed).toBeLessThan(0);
  });
});

describe('the built-in sources', () => {
  it('keyboard / AI / dummy controls are digital', () => {
    for (const type of ['AI', 'DUMMY']) {
      expect(new Controls(type).analogSteering()).toBeNull();
    }
  });

  it('a car built from a control type gets the digital Controls', () => {
    const car = new Car({ x: 0, y: 0, controlType: 'AI' });
    expect(car.controls).toBeInstanceOf(Controls);
    expect(car.controls.analogSteering()).toBeNull();
  });

  it('the phone steers by tilt, and not at all when held level', () => {
    const phone = new PhoneControls(document.createElement('canvas'));
    expect(phone.left).toBe(false);
    expect(phone.right).toBe(false);

    expect(phone.analogSteering()).toBeNull();
    phone.tilt = 0.3;
    expect(phone.analogSteering()).toBe(0.3);
    phone.tilt = -0.2;
    expect(phone.analogSteering()).toBe(-0.2);
  });

  it('a level phone does not steer the car; a tilted one does', () => {
    const phone = new PhoneControls(document.createElement('canvas'));
    const car = rollingCar(phone);
    expect(turnOfOneStep(car)).toBe(0);

    phone.tilt = 0.4;
    expect(turnOfOneStep(car)).toBeCloseTo(-0.4 * STEERING_SPEED, 12);
  });

  it('the webcam wheel always steers by its tilt, 0 included', () => {
    // Its constructor opens the webcam, so the method is read off the class.
    const steering = (tilt: number): number | null =>
      CameraControls.prototype.analogSteering.call({ tilt });
    expect(steering(0.3)).toBe(0.3);
    expect(steering(0)).toBe(0);
  });
});

describe('who loads the DOM-bound control sources', () => {
  const SOURCES = readTsSources(['ts']);
  /** Modules under `ts/` that import a file whose name ends in `name`. */
  const importersOf = (name: string): string[] =>
    Object.keys(SOURCES)
      .filter((file) =>
        new RegExp(`from '[^']*/${name}\\.js'`).test(SOURCES[file]),
      )
      .sort();

  it('only the race page builds the webcam and phone controls', () => {
    const race = ['ts/race/entry.ts', 'ts/simulator/racing/raceSimulator.ts'];
    expect(importersOf('cameraControls')).toEqual(race);
    expect(importersOf('phoneControls')).toEqual(race);
  });

  it('only the webcam controls load the marker detector', () => {
    expect(importersOf('markerDetector')).toEqual([
      'ts/car/controls/cameraControls.ts',
    ]);
  });

  it('car.ts names no concrete source but its own Controls', () => {
    const car = SOURCES['ts/car/car.ts'];
    const controlImports = [...car.matchAll(/from '\.\/controls\/(\w+)\.js'/g)]
      .map((match) => match[1])
      .sort();
    expect(controlImports).toEqual(['controlSource', 'controls']);
  });
});
