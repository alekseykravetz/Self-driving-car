// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorldView } from '../../../ts/viewport/worldView.js';
import { Viewport } from '../../../ts/viewport/viewport.js';
import { MiniMap } from '../../../ts/mini-map/miniMap.js';
import { Camera } from '../../../ts/camera/camera.js';
import { Point } from '../../../ts/math/primitives/point.js';
import { makeSimpleGraph } from '../../helpers/makeGraph.js';
import { mockCanvas2D } from '../../helpers/mockCanvas2D.js';

/**
 * Counts the listeners that are currently registered on a target, by
 * wrapping its add/remove methods. `restore()` puts the originals back.
 */
type AddArgs = Parameters<EventTarget['addEventListener']>;
type RemoveArgs = Parameters<EventTarget['removeEventListener']>;

function trackListeners(target: EventTarget): {
  live: () => number;
  restore: () => void;
} {
  const registered = new Map<string, Set<unknown>>();
  const add = target.addEventListener;
  const remove = target.removeEventListener;
  target.addEventListener = function (
    this: EventTarget,
    type: string,
    listener: AddArgs[1],
    options?: AddArgs[2],
  ): void {
    if (!registered.has(type)) registered.set(type, new Set());
    registered.get(type)!.add(listener);
    add.call(this, type, listener, options);
  };
  target.removeEventListener = function (
    this: EventTarget,
    type: string,
    listener: RemoveArgs[1],
    options?: RemoveArgs[2],
  ): void {
    registered.get(type)?.delete(listener);
    remove.call(this, type, listener, options);
  };
  return {
    live: () => [...registered.values()].reduce((n, set) => n + set.size, 0),
    restore: () => {
      target.addEventListener = add;
      target.removeEventListener = remove;
    },
  };
}

function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  // jsdom has no 2D context; the view objects only need one to exist.
  canvas.getContext = (() =>
    mockCanvas2D().ctx) as unknown as HTMLCanvasElement['getContext'];
  return canvas;
}

function wheel(deltaY: number): WheelEvent {
  return new WheelEvent('wheel', { deltaY, cancelable: true });
}

/** A mouse event at a canvas position (jsdom does not compute offsetX/Y). */
function mouseAt(type: string, x: number, y: number, button = 0): MouseEvent {
  const event = new MouseEvent(type, { button, bubbles: true });
  Object.defineProperty(event, 'offsetX', { value: x });
  Object.defineProperty(event, 'offsetY', { value: y });
  return event;
}

describe('Viewport.dispose', () => {
  let canvas: HTMLCanvasElement;

  beforeEach(() => {
    canvas = makeCanvas(800, 600);
  });

  it('stops the wheel from zooming a disposed viewport', () => {
    const viewport = new Viewport(canvas, 1);
    canvas.dispatchEvent(wheel(100));
    expect(viewport.zoom).toBeCloseTo(1.3, 6);

    viewport.dispose();
    canvas.dispatchEvent(wheel(100));

    expect(viewport.zoom).toBeCloseTo(1.3, 6);
  });

  it('stops middle-button panning, including the window mouseup', () => {
    const viewport = new Viewport(canvas, 1, new Point(0, 0));
    viewport.dispose();

    canvas.dispatchEvent(mouseAt('mousedown', 100, 100, 1));
    canvas.dispatchEvent(mouseAt('mousemove', 160, 130, 1));
    window.dispatchEvent(mouseAt('mouseup', 160, 130, 1));

    expect(viewport.getOffset()).toEqual(new Point(0, 0));
    expect(viewport.offset).toEqual(new Point(0, 0));
  });

  it('abandons a drag that is in progress', () => {
    const viewport = new Viewport(canvas, 1, new Point(0, 0));
    canvas.dispatchEvent(mouseAt('mousedown', 100, 100, 1));
    canvas.dispatchEvent(mouseAt('mousemove', 160, 130, 1));
    expect(viewport.getOffset()).toEqual(new Point(60, 30));

    viewport.dispose();

    // The half-finished pan is dropped, not committed.
    expect(viewport.getOffset()).toEqual(new Point(0, 0));
  });

  it('removes every listener it added, on the canvas and on window', () => {
    const onCanvas = trackListeners(canvas);
    const onWindow = trackListeners(window);
    try {
      const viewport = new Viewport(canvas, 1);
      expect(onCanvas.live()).toBeGreaterThan(0);
      expect(onWindow.live()).toBe(1);

      viewport.dispose();

      expect(onCanvas.live()).toBe(0);
      expect(onWindow.live()).toBe(0);
    } finally {
      onCanvas.restore();
      onWindow.restore();
    }
  });

  it('is idempotent and leaves the viewport queryable', () => {
    const viewport = new Viewport(canvas, 2, new Point(5, 7));
    viewport.dispose();

    expect(() => viewport.dispose()).not.toThrow();
    expect(viewport.getZoom()).toBe(2);
    expect(viewport.getOffset()).toEqual(new Point(5, 7));
  });

  it('leaves a second viewport on the same canvas working', () => {
    const first = new Viewport(canvas, 1);
    first.dispose();
    const second = new Viewport(canvas, 1);

    canvas.dispatchEvent(wheel(100));

    expect(first.zoom).toBe(1);
    expect(second.zoom).toBeCloseTo(1.3, 6);
  });
});

describe('MiniMap.dispose', () => {
  it('removes the input listeners and forgets the recenter callback', () => {
    const canvas = makeCanvas(100, 100);
    const onCanvas = trackListeners(canvas);
    const onWindow = trackListeners(window);
    try {
      const miniMap = new MiniMap(canvas, makeSimpleGraph(), 100);
      const recenter = vi.fn();
      miniMap.setOnRecenter(recenter);
      miniMap.enableInput();
      canvas.dispatchEvent(mouseAt('mousedown', 50, 50));
      expect(recenter).toHaveBeenCalledTimes(1);

      miniMap.dispose();
      canvas.dispatchEvent(mouseAt('mousedown', 50, 50));

      expect(recenter).toHaveBeenCalledTimes(1);
      expect(onCanvas.live()).toBe(0);
      expect(onWindow.live()).toBe(0);
      expect(canvas.style.cursor).toBe('');
      expect(() => miniMap.dispose()).not.toThrow();
    } finally {
      onCanvas.restore();
      onWindow.restore();
    }
  });
});

describe('createWorldView', () => {
  let gameCanvas: HTMLCanvasElement;
  let miniMapCanvas: HTMLCanvasElement;

  beforeEach(() => {
    gameCanvas = makeCanvas(800, 600);
    miniMapCanvas = makeCanvas(100, 100);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds a viewport, a mini-map and a camera for the world', () => {
    const view = createWorldView({
      gameCanvas,
      miniMapCanvas,
      graph: makeSimpleGraph(),
      zoom: 2,
      offset: new Point(10, 20),
      viewportMode: 'touchpad',
      miniMapScaler: 0.02,
      cameraStart: { x: 5, y: 6, angle: 0 },
    });

    expect(view.viewport).toBeInstanceOf(Viewport);
    expect(view.viewport.canvas).toBe(gameCanvas);
    expect(view.viewport.zoom).toBe(2);
    expect(view.viewport.offset).toEqual(new Point(10, 20));
    expect(view.viewport.mode).toBe('touchpad');
    expect(view.miniMap).toBeInstanceOf(MiniMap);
    expect(view.miniMap.getScaler()).toBe(0.02);
    expect(view.camera).toBeInstanceOf(Camera);
    // The camera sits `distanceBehind` (100) behind a car facing up.
    expect(view.camera!.x).toBeCloseTo(5, 6);
    expect(view.camera!.y).toBeCloseTo(106, 6);
    view.dispose();
  });

  it('uses the defaults a host got from the bare constructors', () => {
    const view = createWorldView({
      gameCanvas,
      miniMapCanvas,
      graph: makeSimpleGraph(),
    });

    expect(view.viewport.zoom).toBe(1);
    // No offset: the world origin sits at the canvas corner.
    expect(view.viewport.offset).toEqual(new Point(-400, -300));
    expect(view.viewport.mode).toBe('mouse');
    expect(view.miniMap.getScaler()).toBe(0.05);
    expect(view.camera).toBeNull();
    view.dispose();
  });

  it('recentres the viewport when the mini-map is clicked', () => {
    const view = createWorldView({
      gameCanvas,
      miniMapCanvas,
      graph: makeSimpleGraph(),
      offset: new Point(0, 0),
    });

    // Mini-map centre + 10px at scale 0.05 = 200 world px right of the view
    // point, which starts at the world origin.
    miniMapCanvas.dispatchEvent(mouseAt('mousedown', 60, 50));

    expect(view.viewport.offset.x).toBeCloseTo(-200, 6);
    expect(view.viewport.offset.y).toBeCloseTo(0, 6);
    view.dispose();
  });

  it('leaves the mini-map inert when recentring is switched off', () => {
    const onMiniMap = trackListeners(miniMapCanvas);
    try {
      const view = createWorldView({
        gameCanvas,
        miniMapCanvas,
        graph: makeSimpleGraph(),
        offset: new Point(0, 0),
        miniMapRecenter: false,
      });

      miniMapCanvas.dispatchEvent(mouseAt('mousedown', 60, 50));

      expect(onMiniMap.live()).toBe(0);
      expect(view.viewport.offset).toEqual(new Point(0, 0));
      view.dispose();
    } finally {
      onMiniMap.restore();
    }
  });

  it('routes single-finger touch to the tools in two-finger-only mode', () => {
    const setTouchPanMode = vi.spyOn(Viewport.prototype, 'setTouchPanMode');

    const view = createWorldView({
      gameCanvas,
      miniMapCanvas,
      graph: makeSimpleGraph(),
      touchPanMode: 'two-finger-only',
    });

    expect(setTouchPanMode).toHaveBeenCalledWith('two-finger-only');
    view.dispose();
  });

  it('keeps the listener count flat across world loads', () => {
    const targets = [gameCanvas, miniMapCanvas, window].map(trackListeners);
    const live = (): number => targets.reduce((n, t) => n + t.live(), 0);
    const load = () =>
      createWorldView({
        gameCanvas,
        miniMapCanvas,
        graph: makeSimpleGraph(),
        cameraStart: { x: 0, y: 0, angle: 0 },
      });
    try {
      let view = load();
      const afterFirstLoad = live();
      expect(afterFirstLoad).toBeGreaterThan(0);

      for (let i = 0; i < 3; i++) {
        view.dispose();
        view = load();
        expect(live()).toBe(afterFirstLoad);
      }

      view.dispose();
      expect(live()).toBe(0);
    } finally {
      for (const t of targets) t.restore();
    }
  });

  it('a disposed view no longer moves with input meant for the next', () => {
    const first = createWorldView({
      gameCanvas,
      miniMapCanvas,
      graph: makeSimpleGraph(),
      offset: new Point(0, 0),
    });
    first.dispose();
    const second = createWorldView({
      gameCanvas,
      miniMapCanvas,
      graph: makeSimpleGraph(),
      offset: new Point(0, 0),
    });

    gameCanvas.dispatchEvent(wheel(100));
    miniMapCanvas.dispatchEvent(mouseAt('mousedown', 60, 50));

    expect(first.viewport.zoom).toBe(1);
    expect(first.viewport.offset).toEqual(new Point(0, 0));
    expect(second.viewport.zoom).toBeCloseTo(1.3, 6);
    expect(second.viewport.offset.x).toBeCloseTo(-200, 6);
    second.dispose();
  });
});
