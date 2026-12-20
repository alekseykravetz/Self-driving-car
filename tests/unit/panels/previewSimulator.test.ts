// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreviewSimulatorElement } from '../../../ts/ui/molecules/previewSimulator.js';
import type { PreviewEngine } from '../../../ts/ui/molecules/previewSimulator.js';

/** jsdom has no ResizeObserver; this one records what it observes. */
class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  observed: Element[] = [];
  disconnected = false;
  constructor(readonly callback: () => void) {
    FakeResizeObserver.instances.push(this);
  }
  observe(el: Element): void {
    this.observed.push(el);
  }
  disconnect(): void {
    this.disconnected = true;
  }
}

function makeEngine() {
  return {
    activate: vi.fn(() => Promise.resolve()),
    deactivate: vi.fn(),
    resize: vi.fn(),
  } satisfies PreviewEngine;
}

describe('<preview-simulator>', () => {
  beforeEach(() => {
    FakeResizeObserver.instances = [];
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    document.body.replaceChildren();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function connect(): PreviewSimulatorElement {
    const el = new PreviewSimulatorElement();
    document.body.appendChild(el);
    return el;
  }

  it('is an inert canvas shell until an engine is supplied', async () => {
    const el = connect();

    expect(el.querySelectorAll('canvas.preview-sim-canvas')).toHaveLength(1);
    await expect(el.activate()).resolves.toBeUndefined();
    expect(() => el.deactivate()).not.toThrow();
  });

  it('builds the injected engine once, for its own canvas', () => {
    const el = connect();
    const engine = makeEngine();
    const factory = vi.fn(() => engine);

    el.setEngineFactory(factory);

    expect(factory).toHaveBeenCalledOnce();
    expect(factory).toHaveBeenCalledWith(el.querySelector('canvas'));
    expect(engine.resize).toHaveBeenCalled();
  });

  it('accepts the factory before it is connected', () => {
    const el = new PreviewSimulatorElement();
    const engine = makeEngine();
    const factory = vi.fn(() => engine);

    el.setEngineFactory(factory);
    expect(factory).not.toHaveBeenCalled(); // no canvas yet

    document.body.appendChild(el);

    expect(factory).toHaveBeenCalledOnce();
    expect(factory).toHaveBeenCalledWith(el.querySelector('canvas'));
  });

  it('forwards activate, deactivate and host resizes to the engine', async () => {
    const el = connect();
    const engine = makeEngine();
    el.setEngineFactory(() => engine);
    engine.resize.mockClear();

    await el.activate();
    el.deactivate();
    FakeResizeObserver.instances[0].callback();

    expect(engine.activate).toHaveBeenCalledOnce();
    expect(engine.deactivate).toHaveBeenCalledOnce();
    expect(engine.resize).toHaveBeenCalledOnce();
    expect(FakeResizeObserver.instances[0].observed).toEqual([el]);
  });

  it('stops the engine and its observer when it leaves the page', () => {
    const el = connect();
    const engine = makeEngine();
    el.setEngineFactory(() => engine);

    el.remove();

    expect(engine.deactivate).toHaveBeenCalledOnce();
    expect(FakeResizeObserver.instances[0].disconnected).toBe(true);
  });

  it('connecting twice keeps one canvas and one engine', () => {
    const el = connect();
    const engine = makeEngine();
    const factory = vi.fn(() => engine);
    el.setEngineFactory(factory);

    el.remove();
    document.body.appendChild(el);

    expect(el.querySelectorAll('canvas')).toHaveLength(1);
    expect(factory).toHaveBeenCalledOnce();
    // A fresh observer watches the reconnected element.
    expect(FakeResizeObserver.instances).toHaveLength(2);
    expect(FakeResizeObserver.instances[1].observed).toEqual([el]);
  });
});
