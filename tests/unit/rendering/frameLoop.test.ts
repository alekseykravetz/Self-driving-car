import { describe, it, expect, vi, afterEach } from 'vitest';
import { FrameLoop, LoopState } from '../../../ts/rendering/frameLoop.js';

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

describe('LoopState', () => {
  it('starts unpaused, drawing every frame, with no elapsed frames', () => {
    const state = new LoopState();
    expect(state.paused).toBe(false);
    expect(state.renderInterval).toBe(1);
    expect(state.elapsedFrames).toBe(0);
  });
});
