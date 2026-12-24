// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  computeSimulatorLayout,
  resizeSimulatorLayout,
} from '../../../../ts/simulator/rendering/layoutManager.js';
import type {
  LayoutCanvases,
  LayoutInput,
  LayoutPanelState,
} from '../../../../ts/simulator/rendering/layoutManager.js';
import type { Viewport } from '../../../../ts/viewport/viewport.js';

type Size = [width: number, height: number] | null;

const STATE: LayoutPanelState = {
  arrangement: 'docked',
  showCamera: true,
  showNetwork: false,
  showMiniMap: true,
  showSidePanel: true,
  mapStrip: false,
  layoutMode: 'topview-big',
};

function setWindow(width: number, height: number): void {
  Object.defineProperty(document.documentElement, 'clientWidth', {
    value: width,
    configurable: true,
  });
  vi.stubGlobal('innerHeight', height);
}

function makePage(): LayoutCanvases {
  document.body.innerHTML = `
    <div id="simulatorLayout">
      <canvas id="game"></canvas><canvas id="camera"></canvas>
      <canvas id="mini"></canvas>
      <div id="rightPanel"></div>
      <div id="slot"><canvas id="net"></canvas></div>
    </div>`;
  const canvas = (id: string): HTMLCanvasElement =>
    document.querySelector<HTMLCanvasElement>(`#${id}`)!;
  return {
    gameCanvas: canvas('game'),
    cameraCanvas: canvas('camera'),
    miniMapCanvas: canvas('mini'),
    networkCanvas: canvas('net'),
  };
}

const sizeOf = (canvas: HTMLCanvasElement): Size =>
  canvas.style.display === 'none' ? null : [canvas.width, canvas.height];

let canvases: LayoutCanvases;

beforeEach(() => {
  canvases = makePage();
  // The module remembers the last call: start every test from another one.
  setWindow(1, 1);
  resizeSimulatorLayout(canvases, STATE, null);
  canvases = makePage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('docked', () => {
  const W = 1280;
  const H = 720;
  const layout = (state: Partial<LayoutInput> = {}) =>
    computeSimulatorLayout({
      ...STATE,
      viewportWidth: W,
      viewportHeight: H,
      networkSlot: null,
      ...state,
    });
  const area = (x: number, y: number, width: number, height: number) => ({
    x,
    y,
    width,
    height,
  });

  it('map large: 3D on top of the panel, gone with the panel', () => {
    expect(layout()).toMatchObject({
      map: area(0, 0, 960, H),
      camera: area(960, 0, 320, 180),
      smallView: 'panel',
    });
    expect(layout({ showSidePanel: false })).toMatchObject({
      map: area(0, 0, W, H),
      camera: null,
      smallView: 'none',
    });
  });

  it('3D large in a world: the map on top of the panel, gone with it', () => {
    const layoutMode = 'camera-big';
    expect(layout({ layoutMode })).toMatchObject({
      map: area(960, 0, 320, 180),
      camera: area(0, 0, 960, H),
      smallView: 'panel',
    });
    expect(layout({ layoutMode, showSidePanel: false })).toMatchObject({
      map: null,
      camera: area(0, 0, W, H),
      smallView: 'none',
    });
  });

  it('3D large on the simple road: the map is a strip', () => {
    const strip = { layoutMode: 'camera-big', mapStrip: true } as const;
    expect(layout(strip)).toMatchObject({
      map: area(960 - 216, 16, 200, H - 32),
      camera: area(0, 0, 960, H),
      smallView: 'strip',
    });
    expect(layout({ ...strip, showSidePanel: false }).map).toEqual(
      area(W - 216, 16, 200, H - 32),
    );
    expect(layout({ mapStrip: true }).map).toEqual(area(0, 0, 960, H));
  });

  it('3D off: the map has all the room in either mode', () => {
    for (const layoutMode of ['topview-big', 'camera-big'] as const) {
      expect(layout({ showCamera: false, layoutMode })).toMatchObject({
        map: area(0, 0, 960, H),
        camera: null,
        smallView: 'none',
      });
    }
  });

  it('puts the mini-map in the corner and the scale label beside it', () => {
    expect(layout().miniMap).toEqual(area(16, H - 196, 180, 180));
    expect(layout().scaleLeft).toBe(212);
    expect(layout({ showMiniMap: false })).toMatchObject({
      miniMap: null,
      scaleLeft: undefined,
    });
    // The mini-map covers the 3D view then, not the map.
    expect(layout({ layoutMode: 'camera-big' }).scaleLeft).toBeUndefined();
  });

  it('gives the network the room of its tab while that is open', () => {
    const networkSlot = { width: 320, height: 250 };
    expect(layout({ showNetwork: true, networkSlot }).network).toEqual(
      area(0, 0, 320, 250),
    );
    expect(layout({ networkSlot }).network).toBeNull();
    expect(layout({ showNetwork: true }).network).toBeNull();
    expect(
      layout({ showNetwork: true, networkSlot, showSidePanel: false }).network,
    ).toBeNull();
  });

  it('hidden controls take the panel away, on a phone too', () => {
    const hidden = { controlsHidden: true, showNetwork: true };
    const networkSlot = { width: 320, height: 300 };
    expect(layout({ ...hidden, networkSlot })).toMatchObject({
      map: area(0, 0, W, H),
      camera: null,
      network: null,
      miniMap: area(16, H - 196, 180, 180),
      smallView: 'none',
    });
    expect(
      layout({ ...hidden, layoutMode: 'camera-big', mapStrip: true }),
    ).toMatchObject({
      map: area(W - 216, 16, 200, H - 32),
      smallView: 'strip',
    });
    expect(layout({ ...hidden, viewportWidth: 390 })).toMatchObject({
      arrangement: 'docked',
      map: area(0, 0, 390, H),
    });
  });

  it('resizing the pool card is no layout change', () => {
    setWindow(W, H);
    const card = document.createElement('div');
    card.id = 'trainingManagerPanel';
    const width = vi.fn(() => new DOMRect(0, 0, 300, 236));
    card.getBoundingClientRect = width;
    document.body.append(card);
    const state = { ...STATE, controlsHidden: true };
    const first = resizeSimulatorLayout(canvases, state, null);
    const el = document.getElementById('simulatorLayout')!;
    expect(el.classList.contains('panel-hidden')).toBe(true);
    width.mockReturnValue(new DOMRect(0, 0, 560, 560));
    expect(resizeSimulatorLayout(canvases, state, null)).toBe(first);
  });

  it('places the canvases and tells the stylesheet', () => {
    setWindow(W, H);
    const viewport = { center: null } as unknown as Viewport;
    const state = { ...STATE, layoutMode: 'camera-big' } as const;
    resizeSimulatorLayout(canvases, state, viewport);
    const { gameCanvas, miniMapCanvas } = canvases;
    expect(sizeOf(gameCanvas)).toEqual([320, 180]);
    expect(gameCanvas.style.position).toBe('absolute');
    expect(gameCanvas.style.left).toBe('960px');
    expect(miniMapCanvas.style.top).toBe(`${H - 196}px`);
    // Half of the map's own height, not of the window's.
    expect(viewport.center).toMatchObject({ x: 160, y: 90 });
    const el = document.getElementById('simulatorLayout')!;
    expect(el.classList.contains('docked')).toBe(true);
    expect(el.dataset).toMatchObject({ smallView: 'panel', large: 'camera' });

    // No place for the map: hidden, at its last size.
    resizeSimulatorLayout(
      canvases,
      { ...state, showSidePanel: false },
      viewport,
    );
    expect(sizeOf(gameCanvas)).toBeNull();
    expect([gameCanvas.width, gameCanvas.height]).toEqual([320, 180]);
    expect(el.classList.contains('panel-hidden')).toBe(true);
  });
});

describe('race', () => {
  const race = (state: Partial<LayoutInput> = {}) =>
    computeSimulatorLayout({
      ...STATE,
      arrangement: 'race',
      layoutMode: 'camera-big',
      viewportWidth: 1280,
      viewportHeight: 720,
      networkSlot: null,
      ...state,
    });
  const full = { x: 0, y: 0, width: 1280, height: 720 };
  const inset = { x: 1280 - 336, y: 16, width: 320, height: 200 };
  const miniMap = { x: 1280 - 270, y: 720 - 270, width: 250, height: 250 };

  it('one view fills the window, the other is an inset', () => {
    expect(race()).toMatchObject({
      map: inset,
      camera: full,
      network: null,
      miniMap,
      smallView: 'inset',
    });
    expect(race({ layoutMode: 'topview-big' })).toMatchObject({
      map: full,
      camera: inset,
    });
  });

  it('what is switched off leaves the rest of the picture alone', () => {
    expect(race({ showCamera: false, showMiniMap: false })).toMatchObject({
      map: full,
      camera: null,
      miniMap: null,
      smallView: 'none',
    });
  });

  it('a phone keeps the two halves, whatever its hidden menu says', () => {
    const phone = { viewportWidth: 390, viewportHeight: 845 };
    expect(
      race({ ...phone, showCamera: false, showMiniMap: false }),
    ).toMatchObject({
      map: { x: 0, y: 0, width: 390, height: 422 },
      camera: { x: 0, y: 422, width: 390, height: 422 },
      miniMap: { x: 120, y: 575, width: 250, height: 250 },
      smallView: 'none',
    });
  });

  it('tells the stylesheet through the body', () => {
    const page = document.getElementById('simulatorLayout')!;
    page.removeAttribute('id');
    setWindow(1280, 720);
    resizeSimulatorLayout(
      canvases,
      { ...STATE, arrangement: 'race', layoutMode: 'camera-big' },
      null,
    );
    expect(document.body.dataset).toMatchObject({
      smallView: 'inset',
      large: 'camera',
    });
    expect(canvases.gameCanvas.style.left).toBe('944px');
    delete document.body.dataset.smallView;
    delete document.body.dataset.large;
  });
});

describe('a frame that changes nothing', () => {
  it.each(['docked', 'race'] as const)(
    'writes to no canvas (%s)',
    (arrangement) => {
      setWindow(1280, 720);
      const state = { ...STATE, arrangement };
      const first = resizeSimulatorLayout(canvases, state, null);
      const writes = vi.fn();
      for (const canvas of Object.values(canvases) as HTMLCanvasElement[]) {
        for (const side of ['width', 'height']) {
          Object.defineProperty(canvas, side, { get: () => 1, set: writes });
        }
      }
      expect(resizeSimulatorLayout(canvases, { ...state }, null)).toBe(first);
      expect(writes).not.toHaveBeenCalled();

      // Every input counts.
      setWindow(1281, 720);
      resizeSimulatorLayout(canvases, state, null);
      expect(writes).toHaveBeenCalled();
    },
  );
});

describe('phone', () => {
  const phone = (state: Partial<LayoutInput> = {}) =>
    computeSimulatorLayout({
      ...STATE,
      arrangement: 'docked',
      layoutMode: 'topview-big',
      viewportWidth: 390,
      viewportHeight: 844,
      networkSlot: null,
      showMiniMap: false,
      phoneBottom: 164,
      ...state,
    });
  const large = { x: 0, y: 0, width: 390, height: 680 };
  const small = { x: 240, y: 62, width: 140, height: 88 };

  it('one view down to the bottom block, the other small in its corner', () => {
    expect(phone()).toMatchObject({
      arrangement: 'phone',
      map: large,
      camera: small,
      network: null,
      miniMap: null,
      smallView: 'inset',
      scaleLeft: undefined,
    });
    expect(phone({ layoutMode: 'camera-big' })).toMatchObject({
      map: small,
      camera: large,
    });
    expect(phone({ showCamera: false })).toMatchObject({
      map: large,
      camera: null,
      smallView: 'none',
    });
  });

  it('is what the race gets too', () => {
    const race = { arrangement: 'race', layoutMode: 'camera-big' } as const;
    expect(phone({ ...race, phoneBottom: 64 })).toMatchObject({
      arrangement: 'phone',
      map: small,
      camera: { x: 0, y: 0, width: 390, height: 780 },
    });
  });

  it('the simple road is a strip, no higher than a phone on its side', () => {
    const strip = { layoutMode: 'camera-big', mapStrip: true } as const;
    expect(phone(strip)).toMatchObject({
      map: { x: 288, y: 62, width: 92, height: 210 },
      smallView: 'strip',
    });
    expect(
      phone({ ...strip, viewportWidth: 844, viewportHeight: 390 }).map,
    ).toEqual({ x: 742, y: 62, width: 92, height: 164 });
  });

  it('the mini-map, when switched on, moves the scale label', () => {
    expect(phone({ showMiniMap: true })).toMatchObject({
      miniMap: { x: 10, y: 490, width: 180, height: 180 },
      scaleLeft: 200,
    });
  });

  it('hidden controls leave one view', () => {
    expect(phone({ controlsHidden: true, phoneBottom: 56 })).toMatchObject({
      map: { x: 0, y: 0, width: 390, height: 788 },
      camera: null,
      smallView: 'none',
    });
  });

  it('the network has the room of its sheet', () => {
    const networkSlot = { width: 390, height: 352 };
    expect(phone({ showNetwork: true, networkSlot }).network).toEqual({
      x: 0,
      y: 0,
      ...networkSlot,
    });
    expect(phone({ showNetwork: true }).network).toBeNull();
  });

  it('ends at 899 px', () => {
    expect(phone({ viewportWidth: 899 }).arrangement).toBe('phone');
    expect(phone({ viewportWidth: 900 }).arrangement).toBe('docked');
  });

  it('never makes a view empty', () => {
    const lying = phone({ viewportHeight: 100, layoutMode: 'camera-big' });
    expect(lying.map!.height).toBeGreaterThan(0);
    expect(lying.camera!.height).toBeGreaterThan(0);
  });

  it('measures <phone-nav>, and a resize goes there and back', () => {
    const nav = document.createElement('phone-nav');
    nav.getBoundingClientRect = () => new DOMRect(0, 0, 390, 164);
    document.body.append(nav);
    const state = { ...STATE, arrangement: 'docked' } as const;
    const page = document.getElementById('simulatorLayout')!;
    setWindow(1280, 720);
    resizeSimulatorLayout(canvases, state, null);
    const wide = sizeOf(canvases.gameCanvas);
    setWindow(390, 844);
    resizeSimulatorLayout(canvases, state, null);
    expect(sizeOf(canvases.gameCanvas)).toEqual([390, 680]);
    expect(page.classList.contains('docked')).toBe(false);
    expect(page.dataset.smallView).toBe('inset');
    setWindow(1280, 720);
    resizeSimulatorLayout(canvases, state, null);
    expect(sizeOf(canvases.gameCanvas)).toEqual(wide);
    expect(page.classList.contains('docked')).toBe(true);
    nav.remove();
  });
});
