import { describe, expect, it } from 'vitest';
import {
  SHOW_SECONDS,
  TeachingProgress,
  type TeachingFrame,
} from '../../../../ts/simulator/humanTraining/teachingProgress.js';

const FPS = 60;
const showing: TeachingFrame = {
  autopilot: false,
  correcting: false,
  learning: true,
  driving: true,
  moving: true,
};
const alone: TeachingFrame = { ...showing, autopilot: true, driving: false };

/** Feeds `seconds` of one frame; returns how often it said "ready". */
function run(p: TeachingProgress, frame: TeachingFrame, seconds: number) {
  let ready = 0;
  for (let i = 0; i < seconds * FPS; i++) if (p.update(frame)) ready++;
  return ready;
}

describe('TeachingProgress', () => {
  it('hands over once, after enough driving was shown', () => {
    const p = new TeachingProgress();
    expect(run(p, showing, SHOW_SECONDS / 2)).toBe(0);
    expect(p.shown).toBeCloseTo(0.5);
    expect(run(p, showing, SHOW_SECONDS)).toBe(1);
    expect(p.shown).toBe(1);
  });

  it('counts only driving that teaches', () => {
    const p = new TeachingProgress();
    run(p, { ...showing, learning: false }, 5);
    run(p, { ...showing, driving: false }, 5);
    run(p, { ...showing, moving: false }, 5);
    expect(p.shown).toBe(0);
  });

  it('counts the time alone, and a correction or a crash ends it', () => {
    const p = new TeachingProgress();
    run(p, alone, 5);
    expect([p.step, p.soloSeconds, p.bestSoloSeconds]).toEqual(['drive', 5, 5]);
    p.update({ ...alone, correcting: true });
    expect([p.step, p.soloSeconds, p.bestSoloSeconds]).toEqual([
      'correct',
      0,
      5,
    ]);
    run(p, alone, 2);
    p.endSolo();
    expect([p.step, p.soloSeconds, p.bestSoloSeconds]).toEqual(['drive', 0, 5]);
  });

  it('starts the showing again when the person takes the wheel back', () => {
    const p = new TeachingProgress();
    run(p, showing, SHOW_SECONDS);
    run(p, alone, 1);
    p.update({ ...showing, driving: false });
    expect([p.step, p.shown]).toEqual(['show', 0]);
    expect(run(p, showing, SHOW_SECONDS)).toBe(1);
  });
});
