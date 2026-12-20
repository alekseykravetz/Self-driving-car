import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  FrameLoop,
  LoopState,
  MAX_CATCH_UP_STEPS,
} from '../../../ts/rendering/frameLoop.js';

// ── Helpers ───────────────────────────────────────────────

type FrameCallback = (time: number) => void;

/**
 * Deterministic stand-in for the browser's frame queue: frames run only when
 * the test flushes them. `firstHandle` lets a test hand out the handle 0.
 */
function stubFrameQueue(firstHandle = 1) {
  const pending = new Map<number, FrameCallback>();
  let nextHandle = firstHandle;
  let requested = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameCallback): number => {
    requested++;
    pending.set(nextHandle, cb);
    return nextHandle++;
  });
  vi.stubGlobal('cancelAnimationFrame', (handle: number): void => {
    pending.delete(handle);
  });
  return {
    /** Frames waiting to run. */
    get size(): number {
      return pending.size;
    },
    /** How many frames were ever requested. */
    get requested(): number {
      return requested;
    },
    /** Run the frames pending right now (not the ones they schedule). */
    flush(time = 0): void {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const cb of callbacks) cb(time);
    },
  };
}

/** A loop over a host that records every call, in order. */
function makeLoop(overrides: { step?: () => void; render?: () => void } = {}) {
  const calls: string[] = [];
  const errors: unknown[] = [];
  const loop = new FrameLoop({
    step: () => {
      calls.push('step');
      overrides.step?.();
    },
    render: (time) => {
      calls.push(`render@${time}`);
      overrides.render?.();
    },
    onError: (error) => errors.push(error),
  });
  return { loop, calls, errors };
}

// ── Tests ─────────────────────────────────────────────────

describe('FrameLoop', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('start()', () => {
    it('schedules a frame without running one', () => {
      const frames = stubFrameQueue();
      const { loop, calls } = makeLoop();

      expect(loop.running).toBe(false);
      loop.start();

      expect(loop.running).toBe(true);
      expect(frames.size).toBe(1);
      expect(calls).toEqual([]);
    });

    it('is idempotent: starting a running loop never adds a second loop', () => {
      const frames = stubFrameQueue();
      const { loop, calls } = makeLoop();

      loop.start();
      loop.start();
      loop.start();
      expect(frames.size).toBe(1);

      // One frame steps once, renders once, and has exactly one successor.
      frames.flush(16);
      expect(calls).toEqual(['step', 'render@16']);
      expect(frames.size).toBe(1);

      loop.start();
      frames.flush(32);
      expect(calls).toEqual(['step', 'render@16', 'step', 'render@32']);
      expect(frames.size).toBe(1);
    });

    it('keeps running frame after frame', () => {
      const frames = stubFrameQueue();
      const { loop, calls } = makeLoop();

      loop.start();
      for (let i = 0; i < 5; i++) frames.flush(i);

      expect(calls.filter((c) => c === 'step')).toHaveLength(5);
      expect(frames.requested).toBe(6);
      expect(loop.running).toBe(true);
    });

    it('treats a frame handle of 0 as a pending frame', () => {
      const frames = stubFrameQueue(0);
      const { loop } = makeLoop();

      loop.start();
      loop.start();
      expect(frames.size).toBe(1);

      loop.stop();
      expect(frames.size).toBe(0);
    });
  });

  describe('startNow()', () => {
    it('runs the first frame synchronously, then keeps the loop running', () => {
      const frames = stubFrameQueue();
      const { loop, calls } = makeLoop();

      loop.startNow(7);

      expect(calls).toEqual(['step', 'render@7']);
      expect(loop.running).toBe(true);
      expect(frames.size).toBe(1);
    });

    it('is idempotent: on a running loop it runs no frame and adds no loop', () => {
      const frames = stubFrameQueue();
      const { loop, calls } = makeLoop();

      loop.startNow();
      loop.startNow();
      loop.start();

      expect(calls).toEqual(['step', 'render@0']);
      expect(frames.size).toBe(1);
    });
  });

  describe('stop()', () => {
    it('cancels the pending frame', () => {
      const frames = stubFrameQueue();
      const { loop, calls } = makeLoop();

      loop.start();
      loop.stop();

      expect(loop.running).toBe(false);
      expect(frames.size).toBe(0);
      frames.flush();
      expect(calls).toEqual([]);
    });

    it('is safe on a loop that never started, and twice in a row', () => {
      const frames = stubFrameQueue();
      const { loop } = makeLoop();

      expect(() => {
        loop.stop();
        loop.stop();
      }).not.toThrow();
      expect(frames.size).toBe(0);
    });

    it('called from inside a frame, schedules no further frame', () => {
      const frames = stubFrameQueue();
      const host = makeLoop({ render: () => host.loop.stop() });

      host.loop.start();
      frames.flush();

      expect(host.loop.running).toBe(false);
      expect(frames.size).toBe(0);
    });

    it('followed by start() inside the same frame leaves exactly one loop', () => {
      const frames = stubFrameQueue();
      const host = makeLoop({
        render: () => {
          host.loop.stop();
          host.loop.start();
        },
      });

      host.loop.start();
      frames.flush();

      expect(host.loop.running).toBe(true);
      expect(frames.size).toBe(1);
    });

    it('can be started again', () => {
      const frames = stubFrameQueue();
      const { loop, calls } = makeLoop();

      loop.start();
      loop.stop();
      loop.start();
      frames.flush(3);

      expect(calls).toEqual(['step', 'render@3']);
      expect(frames.size).toBe(1);
    });
  });

  describe('a frame that throws', () => {
    it('in step: stops the loop, keeps the error, reports it once, schedules nothing', () => {
      const frames = stubFrameQueue();
      const boom = new Error('step failed');
      const { loop, calls, errors } = makeLoop({
        step: () => {
          throw boom;
        },
      });

      loop.start();
      expect(loop.error).toBeNull();
      frames.flush();

      expect(loop.running).toBe(false);
      expect(loop.error).toBe(boom);
      expect(errors).toEqual([boom]);
      // The frame ended at the throw: no render, no successor.
      expect(calls).toEqual(['step']);
      expect(frames.size).toBe(0);
      expect(frames.requested).toBe(1);

      // Nothing is left to run.
      frames.flush();
      expect(errors).toHaveLength(1);
    });

    it('in render: stops the loop the same way', () => {
      const frames = stubFrameQueue();
      const boom = new Error('render failed');
      const { loop, errors } = makeLoop({
        render: () => {
          throw boom;
        },
      });

      loop.start();
      frames.flush();

      expect(loop.running).toBe(false);
      expect(loop.error).toBe(boom);
      expect(errors).toEqual([boom]);
      expect(frames.size).toBe(0);
    });

    it('in the synchronous first frame of startNow(): does not escape to the caller', () => {
      const frames = stubFrameQueue();
      const boom = new Error('first frame failed');
      const { loop, errors } = makeLoop({
        step: () => {
          throw boom;
        },
      });

      expect(() => loop.startNow()).not.toThrow();

      expect(loop.running).toBe(false);
      expect(errors).toEqual([boom]);
      expect(frames.size).toBe(0);
    });

    it('can be restarted: the error is cleared and frames run again', () => {
      const frames = stubFrameQueue();
      let failing = true;
      const { loop, calls, errors } = makeLoop({
        step: () => {
          if (failing) throw new Error('once');
        },
      });

      loop.start();
      frames.flush();
      expect(loop.running).toBe(false);
      expect(loop.error).toBeInstanceOf(Error);

      failing = false;
      loop.start();
      expect(loop.running).toBe(true);
      expect(loop.error).toBeNull();
      expect(frames.size).toBe(1);

      frames.flush(9);
      expect(calls).toEqual(['step', 'step', 'render@9']);
      expect(errors).toHaveLength(1);
      expect(frames.size).toBe(1);
    });
  });

  describe('suspend() / resume()', () => {
    it('skips step but keeps rendering while suspended', () => {
      const frames = stubFrameQueue();
      const { loop, calls } = makeLoop();

      loop.start();
      loop.suspend();
      expect(loop.suspended).toBe(true);
      frames.flush(1);
      frames.flush(2);

      expect(calls).toEqual(['render@1', 'render@2']);
      expect(loop.running).toBe(true);

      loop.resume();
      expect(loop.suspended).toBe(false);
      frames.flush(3);
      expect(calls).toEqual(['render@1', 'render@2', 'step', 'render@3']);
    });

    it('nests: the loop steps again only after every suspend is resumed', () => {
      const frames = stubFrameQueue();
      const { loop, calls } = makeLoop();

      loop.start();
      loop.suspend();
      loop.suspend();

      loop.resume();
      expect(loop.suspended).toBe(true);
      frames.flush(1);
      expect(calls).toEqual(['render@1']);

      loop.resume();
      expect(loop.suspended).toBe(false);
      frames.flush(2);
      expect(calls).toEqual(['render@1', 'step', 'render@2']);
    });

    it('never goes below zero: an unmatched resume() is ignored', () => {
      const frames = stubFrameQueue();
      const { loop, calls } = makeLoop();

      loop.resume();
      loop.resume();
      expect(loop.suspended).toBe(false);

      // One suspend still suspends — the extra resumes left no credit.
      loop.suspend();
      expect(loop.suspended).toBe(true);
      loop.start();
      frames.flush(1);
      expect(calls).toEqual(['render@1']);
    });

    it('is independent of start/stop', () => {
      const frames = stubFrameQueue();
      const { loop, calls } = makeLoop();

      loop.suspend();
      loop.start();
      loop.stop();
      expect(loop.suspended).toBe(true);

      loop.resume();
      loop.start();
      frames.flush(4);
      expect(calls).toEqual(['step', 'render@4']);
    });
  });
});

describe('FrameLoop real-time pacing', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const count = (calls: string[], what: string): number =>
    calls.filter((c) => c.startsWith(what)).length;

  /** A paced loop that has run its base frame at t = 0. */
  function pacedLoop(rate = 60) {
    const frames = stubFrameQueue();
    const made = makeLoop();
    made.loop.setStepRate(rate);
    made.loop.start();
    frames.flush(0);
    made.calls.length = 0;
    return { ...made, frames };
  }

  /** Run `hz` evenly spaced frames: exactly one second of display time. */
  function runOneSecond(
    frames: ReturnType<typeof stubFrameQueue>,
    hz: number,
    from = 0,
  ): void {
    for (let k = 1; k <= hz; k++) frames.flush(from + (k * 1000) / hz);
  }

  it('is off by default: one step per animation frame at any rate', () => {
    const frames = stubFrameQueue();
    const { loop, calls } = makeLoop();
    expect(loop.stepRate).toBeNull();
    loop.start();
    runOneSecond(frames, 144);
    expect(count(calls, 'step')).toBe(144);
    expect(count(calls, 'render')).toBe(144);
  });

  it('reports the rate it was given', () => {
    const { loop } = makeLoop();
    loop.setStepRate(60);
    expect(loop.stepRate).toBeCloseTo(60, 10);
    loop.setStepRate(null);
    expect(loop.stepRate).toBeNull();
  });

  it('rejects a rate that is not positive', () => {
    const { loop } = makeLoop();
    expect(() => loop.setStepRate(0)).toThrow(RangeError);
    expect(() => loop.setStepRate(-60)).toThrow(RangeError);
    expect(() => loop.setStepRate(Number.NaN)).toThrow(RangeError);
  });

  it('steps once on its first frame, whatever the timestamp', () => {
    const frames = stubFrameQueue();
    const { loop, calls } = makeLoop();
    loop.setStepRate(60);
    loop.start();
    frames.flush(123456);
    expect(calls).toEqual(['step', 'render@123456']);
  });

  it('gives 60 steps over one second of 144 Hz frames', () => {
    const { calls, frames } = pacedLoop();
    runOneSecond(frames, 144);
    expect(count(calls, 'step')).toBe(60);
  });

  it.each([60, 75, 90, 120, 165, 240])(
    'gives 60 steps over one second at %i Hz',
    (hz) => {
      const { calls, frames } = pacedLoop();
      runOneSecond(frames, hz);
      expect(count(calls, 'step')).toBe(60);
    },
  );

  it('catches up on a slower display: 60 steps over one second at 30 Hz', () => {
    const { calls, frames } = pacedLoop();
    runOneSecond(frames, 30);
    expect(count(calls, 'step')).toBe(60);
    expect(count(calls, 'render')).toBe(30);
  });

  it('draws only the frames that stepped', () => {
    const { calls, frames } = pacedLoop();
    runOneSecond(frames, 144);
    expect(count(calls, 'render')).toBe(60);
    // Every render directly follows a step: no frame is drawn twice.
    calls.forEach((call, i) => {
      if (call.startsWith('render')) expect(calls[i - 1]).toBe('step');
    });
  });

  it('keeps scheduling frames through the ones it skips', () => {
    const { loop, frames } = pacedLoop();
    frames.flush(1); // 1 ms later: no step is due
    expect(frames.size).toBe(1);
    expect(loop.running).toBe(true);
  });

  it('steps exactly once per frame at about the step rate, despite jitter', () => {
    const { calls, frames } = pacedLoop();
    let t = 0;
    // 16.2 / 17.1 ms alternate around the 16.67 ms period.
    for (let k = 0; k < 40; k++) {
      t += k % 2 === 0 ? 16.2 : 17.1;
      frames.flush(t);
    }
    expect(count(calls, 'step')).toBe(40);
    expect(calls.filter((_, i) => i % 2 === 0)).toEqual(Array(40).fill('step'));
  });

  it('never runs more than MAX_CATCH_UP_STEPS steps in one frame', () => {
    const { calls, frames } = pacedLoop();
    frames.flush(5000); // a 5 s stall (a hidden tab)
    expect(count(calls, 'step')).toBe(MAX_CATCH_UP_STEPS);
    expect(count(calls, 'render')).toBe(1);
    // The stall is dropped, not replayed: the next frame is back to normal.
    calls.length = 0;
    frames.flush(5000 + 1000 / 60);
    expect(count(calls, 'step')).toBe(1);
  });

  it('ignores a timestamp that goes backwards', () => {
    const { calls, frames } = pacedLoop();
    frames.flush(100);
    calls.length = 0;
    frames.flush(50);
    expect(calls).toEqual([]);
  });

  it('owes nothing for the time spent suspended', () => {
    const { loop, calls, frames } = pacedLoop();
    loop.suspend();
    frames.flush(1000);
    frames.flush(2000);
    // Suspended frames still render (the host keeps its layout sized).
    expect(calls).toEqual(['render@1000', 'render@2000']);
    loop.resume();
    calls.length = 0;
    frames.flush(2000 + 1000 / 60);
    expect(count(calls, 'step')).toBe(1);
  });

  it('stops catching up when a step stops the loop', () => {
    const frames = stubFrameQueue();
    let steps = 0;
    const { loop, calls } = makeLoop({
      step: () => {
        steps++;
        if (steps === 2) loop.stop();
      },
    });
    loop.setStepRate(60);
    loop.start();
    frames.flush(0);
    frames.flush(1000); // 3 steps due; the first of them stops the loop
    expect(count(calls, 'step')).toBe(2);
    expect(frames.size).toBe(0);
  });

  it('starts afresh after stop(): the pause is not owed', () => {
    const { loop, calls, frames } = pacedLoop();
    loop.stop();
    loop.start();
    frames.flush(9000);
    expect(calls).toEqual(['step', 'render@9000']);
  });

  it('startNow() steps once and measures from the first animation frame', () => {
    const frames = stubFrameQueue();
    const { loop, calls } = makeLoop();
    loop.setStepRate(60);
    loop.startNow(0);
    expect(calls).toEqual(['step', 'render@0']);
    // The first real frame carries a page-load timestamp, not a 7 s debt.
    frames.flush(7000);
    expect(count(calls, 'step')).toBe(2);
    calls.length = 0;
    runOneSecond(frames, 144, 7000);
    expect(count(calls, 'step')).toBe(60);
  });

  it('goes back to one step per frame when pacing is switched off', () => {
    const { loop, calls, frames } = pacedLoop();
    loop.setStepRate(null);
    runOneSecond(frames, 144);
    expect(count(calls, 'step')).toBe(144);
  });
});

describe('LoopState', () => {
  it('starts unpaused, drawing every frame, with no elapsed frames', () => {
    const state = new LoopState();
    expect(state.paused).toBe(false);
    expect(state.renderInterval).toBe(1);
    expect(state.elapsedFrames).toBe(0);
  });
});
