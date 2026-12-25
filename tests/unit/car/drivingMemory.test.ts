import { describe, expect, it } from 'vitest';
import { DrivingMemory } from '../../../ts/car/brain/drivingMemory.js';
import { mulberry32 } from '../../../ts/math/utils.js';

const at = (frame: number, turn = 0) => ({
  inputs: [frame],
  targets: [1, turn],
  frame,
});

describe('DrivingMemory', () => {
  it('draws rare manoeuvres as often as straight driving', () => {
    const memory = new DrivingMemory(mulberry32(1));
    for (let i = 0; i < 1000; i++) memory.add(at(i), false);
    for (let i = 0; i < 10; i++) memory.add(at(i, 1), true);
    let turns = 0;
    for (let i = 0; i < 1000; i++) turns += memory.pick().targets[1];
    expect(turns).toBeGreaterThan(400);
    expect(turns).toBeLessThan(600);
  });

  it('draws from the only kind there is', () => {
    const straight = new DrivingMemory(mulberry32(1));
    straight.add(at(1), false);
    const turns = new DrivingMemory(mulberry32(1));
    turns.add(at(1, 1), true);
    for (let i = 0; i < 20; i++) {
      expect(straight.pick().targets[1]).toBe(0);
      expect(turns.pick().targets[1]).toBe(1);
    }
  });

  it('forgets what was recorded since a frame', () => {
    const memory = new DrivingMemory(mulberry32(1));
    for (let i = 0; i < 10; i++) memory.add(at(i), i % 2 === 0);
    memory.forgetSince(4);
    expect(memory.size).toBe(4);
  });

  it('stays bounded and still remembers the beginning when full', () => {
    const memory = new DrivingMemory(mulberry32(1));
    for (let i = 0; i < 30_000; i++) memory.add(at(i), false);
    expect(memory.size).toBe(20_000);
    let early = 0;
    for (let i = 0; i < 1000; i++) {
      if (memory.pick().inputs[0] < 10_000) early++;
    }
    expect(early).toBeGreaterThan(100);
  });
});
