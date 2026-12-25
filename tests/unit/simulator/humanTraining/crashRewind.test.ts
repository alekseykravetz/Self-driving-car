import { describe, expect, it } from 'vitest';
import { CrashRewind } from '../../../../ts/simulator/humanTraining/crashRewind.js';

const pose = (x: number) => ({ x, y: 0, angle: 0, speed: 1 });

function drive(rewind: CrashRewind, from: number, frames: number): void {
  for (let i = 0; i < frames; i++) rewind.record(pose(from + i));
}

describe('CrashRewind', () => {
  it('goes back three seconds', () => {
    const rewind = new CrashRewind();
    drive(rewind, 0, 500);
    expect(rewind.afterCrash()).toEqual(pose(320));
  });

  it('goes to the start when nothing was driven', () => {
    expect(new CrashRewind().afterCrash()).toBeNull();
  });

  it('gives a spot up after four crashes', () => {
    const rewind = new CrashRewind();
    drive(rewind, 0, 300);
    for (let i = 0; i < 4; i++) {
      expect(rewind.afterCrash()).toEqual(pose(120));
      drive(rewind, 121, 100);
    }
    expect(rewind.afterCrash()).toBeNull();
  });

  it('counts afresh once the car got past the spot', () => {
    const rewind = new CrashRewind();
    drive(rewind, 0, 300);
    for (let i = 0; i < 10; i++) {
      expect(rewind.afterCrash()).not.toBeNull();
      drive(rewind, 0, 400);
    }
  });

  it('does not go back across a reset', () => {
    const rewind = new CrashRewind();
    drive(rewind, 0, 300);
    rewind.reset();
    rewind.record(pose(900));
    expect(rewind.afterCrash()).toEqual(pose(900));
  });
});
