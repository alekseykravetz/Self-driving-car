import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SimulatorShell } from '../../../../ts/simulator/core/simulatorShell.js';
import type { LayoutMode } from '../../../../ts/simulation/types.js';
import type { AnimationLoopToolbarElement } from '../../../../ts/ui/molecules/animationLoopToolbar.js';
import type { LayoutToolbarElement } from '../../../../ts/ui/molecules/layoutToolbar.js';
import type { WorldLayersToolbarElement } from '../../../../ts/ui/molecules/worldLayersToolbar.js';
import type { WorldSetupElement } from '../../../../ts/ui/organisms/worldSetup.js';
import type { WorldLayerVisibility } from '../../../../ts/world/types.js';
import { DEFAULT_LAYER_VISIBILITY } from '../../../../ts/world/types.js';
import { Graph } from '../../../../ts/math/graph/graph.js';
import { SIMULATION_FPS } from '../../../../ts/math/worldUnits.js';
import type { NeuralNetwork } from '../../../../ts/neural-network/network.js';
import { Point } from '../../../../ts/math/primitives/point.js';
import { Segment } from '../../../../ts/math/primitives/segment.js';
import { Light } from '../../../../ts/world/markings/light.js';
import { World } from '../../../../ts/world/world.js';
import { mockCanvas2D } from '../../../helpers/mockCanvas2D.js';
import { setupImageMock } from '../../../helpers/setupImageMock.js';
// ── Helpers ───────────────────────────────────────────────

const LS_SIM_LAYERS_KEY = 'sim:worldLayers';

/** Create a minimal CanvasRenderingContext2D mock with standard methods. */
function makeMockCtx(): CanvasRenderingContext2D {
  return {
    canvas: { width: 800, height: 600 },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    arc: vi.fn(),
    arcTo: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    setTransform: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    clearRect: vi.fn(),
    measureText: vi.fn(() => ({ width: 0 })),
    fillText: vi.fn(),
    drawImage: vi.fn(),
    rect: vi.fn(),
    setLineDash: vi.fn(),
    createRadialGradient: vi.fn(() => ({
      addColorStop: vi.fn(),
    })),
    createLinearGradient: vi.fn(() => ({
      addColorStop: vi.fn(),
    })),
  } as unknown as CanvasRenderingContext2D;
}

function makeMockCanvas(): HTMLCanvasElement {
  const ctx = makeMockCtx();
  const el = {
    width: 800,
    height: 600,
    getContext: vi.fn((type: string) => (type === '2d' ? ctx : null)),
    style: {} as CSSStyleDeclaration,
    classList: {
      toggle: vi.fn(),
      add: vi.fn(),
      remove: vi.fn(),
      contains: vi.fn(() => false),
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    getBoundingClientRect: vi.fn(() => ({
      left: 0,
      top: 0,
      width: 800,
      height: 600,
      right: 800,
      bottom: 600,
    })),
  } as unknown as HTMLCanvasElement;
  return el;
}

/** The frame the shell's loop has scheduled (the stubbed frame queue). */
let pendingFrame: ((time: number) => void) | null = null;

/**
 * The animation-loop toolbar is a view: the shell pushes loop state in
 * (`setPaused` / `setRenderInterval` / `setElapsedFrames` / `recordFrame`)
 * and registers listeners for the user's clicks.
 */
function makeLoopToolbarMock() {
  return {
    setPauseToggleListener: vi.fn<(cb: () => void) => void>(),
    setRenderIntervalListener:
      vi.fn<(cb: (interval: number) => void) => void>(),
    setResetTimeListener: vi.fn<(cb: () => void) => void>(),
    setPaused: vi.fn(),
    setRenderInterval: vi.fn(),
    setElapsedFrames: vi.fn(),
    recordFrame: vi.fn(),
    addEventListener: vi.fn(),
    querySelector: vi.fn(),
  };
}

function makeMockToolbars() {
  const animationLoopToolbarMock = makeLoopToolbarMock();
  const animationLoopToolbar =
    animationLoopToolbarMock as unknown as AnimationLoopToolbarElement;

  const layoutToolbar = {
    showCameraView: true,
    showVisualizer: true,
    showMiniMap: true,
    layoutMode: 'topview-big' as LayoutMode,
    applyMobileDefaults: vi.fn(),
    addEventListener: vi.fn(),
    querySelector: vi.fn(),
    querySelectorAll: vi.fn(() => []),
  } as unknown as LayoutToolbarElement;

  const toolbarPanel = {
    setRenderIntervalListener:
      vi.fn<(listener: (interval: number) => void) => void>(),
    setRenderInterval: vi.fn(),
    setViewportModeListener: vi.fn(),
    addEventListener: vi.fn(),
    querySelector: vi.fn(),
  } as unknown as WorldSetupElement;

  return {
    animationLoopToolbar,
    animationLoopToolbarMock,
    layoutToolbar,
    toolbarPanel,
  };
}

/** What the user does on the toolbar: choose a render interval. */
function chooseRenderInterval(
  toolbars: ReturnType<typeof makeMockToolbars>,
  interval: number,
): void {
  const listener =
    toolbars.animationLoopToolbarMock.setRenderIntervalListener.mock
      .calls[0][0];
  listener(interval);
}

function makeWorldLayersToolbarMock() {
  return {
    hideItems: vi.fn(),
    setVisibility: vi.fn(),
    setChangeListener: vi.fn(),
    setHeatmapChangeListener: vi.fn(),
    addEventListener: vi.fn(),
    querySelector: vi.fn(),
    querySelectorAll: vi.fn(() => []),
  } as unknown as WorldLayersToolbarElement;
}

// ── Concrete test subclass ────────────────────────────────

class TestShell extends SimulatorShell {
  updateCalled = false;
  drawCalled = false;
  lastDrawTime = 0;
  isPausedValue = false;
  onPausedRenderCalled = false;

  updateCount = 0;

  override update(): void {
    this.updateCalled = true;
    this.updateCount++;
  }

  override draw(time: number): void {
    this.drawCalled = true;
    this.lastDrawTime = time;
  }

  override isPaused(): boolean {
    return this.isPausedValue || super.isPaused();
  }

  override onPausedRender(): void {
    this.onPausedRenderCalled = true;
  }

  /**
   * Run one animation frame at `time`: the first call starts the loop (which
   * runs its first frame synchronously), later calls fire the frame the loop
   * scheduled.
   */
  runAnimate(time: number): void {
    if (!this.loop.running) {
      this.animate(time);
      return;
    }
    const frame = pendingFrame;
    pendingFrame = null;
    frame?.(time);
  }

  /** Public view of the protected real-time pacing switch. */
  paceInRealTime(): void {
    this.useRealTimePacing();
  }

  /** Public view of the protected blocking-modal hold. */
  holdForModal(open: boolean): void {
    this.setModalOpen(open);
  }

  /** Public view of the protected frame loop. */
  get exposedLoop(): SimulatorShell['loop'] {
    return this.loop;
  }

  /** Public view of the protected `networkCtx`, for spying. */
  get exposedNetworkCtx(): CanvasRenderingContext2D {
    return this.networkCtx;
  }
}

/**
 * A shell that steps and draws a real `World` the way every simulator does:
 * `world.update()` in `update()`, `world.draw()` in `draw()`.
 */
class WorldShell extends TestShell {
  world = makeWorldWithLight();
  worldDraws = 0;
  #ctx = mockCanvas2D().ctx;

  override update(): void {
    super.update();
    this.world.update();
  }

  override draw(time: number): void {
    super.draw(time);
    this.world.draw(this.#ctx, { viewPoint: new Point(0, 0) });
    this.worldDraws++;
  }
}

/** A T-junction with one traffic light at the crossroad. */
function makeWorldWithLight(): World {
  setupImageMock();
  const center = new Point(0, 0);
  const arms = [new Point(0, 300), new Point(0, -300), new Point(300, 0)];
  const world = new World(
    new Graph(
      [center, ...arms],
      arms.map((arm) => new Segment(center, arm)),
    ),
  );
  world.generate({ buildings: false, trees: false });
  world.markings.push(new Light(new Point(0, 60), new Point(0, -1), 50));
  // Register the light with the traffic manager (what the first draw does).
  world.trafficManager.syncControlCenters(world.graphRevision);
  return world;
}

// ── Factory ───────────────────────────────────────────────

function createShell<T extends TestShell = TestShell>(opts?: {
  noWorldLayersToolbar?: boolean;
  /** Build the page without an `<animation-loop-toolbar>`. */
  noLoopToolbar?: boolean;
  mobile?: boolean;
  /** Shell subclass to construct (default: `TestShell`). */
  ShellClass?: new (...args: ConstructorParameters<typeof SimulatorShell>) => T;
  /** The page host's time-sliced world build (default: resolves at once). */
  prebuildWorld?: (raw: unknown) => Promise<void>;
}): {
  shell: T;
  canvases: {
    game: HTMLCanvasElement;
    network: HTMLCanvasElement;
    miniMap: HTMLCanvasElement;
    camera: HTMLCanvasElement;
  };
  toolbars: ReturnType<typeof makeMockToolbars>;
  worldLayersToolbar: ReturnType<typeof makeWorldLayersToolbarMock> | null;
} {
  const game = makeMockCanvas();
  const network = makeMockCanvas();
  const miniMap = makeMockCanvas();
  const camera = makeMockCanvas();
  const toolbars = makeMockToolbars();
  const wlt = opts?.noWorldLayersToolbar ? null : makeWorldLayersToolbarMock();

  const host = {
    toolbarPanel: toolbars.toolbarPanel,
    layoutToolbar: toolbars.layoutToolbar,
    animationLoopToolbar: opts?.noLoopToolbar
      ? null
      : toolbars.animationLoopToolbar,
    worldLayersToolbar: wlt,
    prebuildWorld: opts?.prebuildWorld ?? (() => Promise.resolve()),
  } as unknown as import('../../../../ts/simulator/views/simulatorPageHost.js').SimulatorPageHost;

  const ShellClass = (opts?.ShellClass ?? TestShell) as new (
    ...args: ConstructorParameters<typeof SimulatorShell>
  ) => T;
  const shell = new ShellClass(game, network, miniMap, camera, host);

  return {
    shell,
    canvases: { game, network, miniMap, camera },
    toolbars,
    worldLayersToolbar: wlt,
  };
}

// ── Tests ─────────────────────────────────────────────────

describe('SimulatorShell', () => {
  let lsStore: Record<string, string>;

  beforeEach(() => {
    lsStore = {};
    vi.stubGlobal('localStorage', {
      getItem: vi.fn((key: string) => lsStore[key] ?? null),
      setItem: vi.fn((key: string, value: string) => {
        lsStore[key] = value;
      }),
      removeItem: vi.fn((key: string) => {
        delete lsStore[key];
      }),
      clear: vi.fn(() => {
        for (const k in lsStore) delete lsStore[k];
      }),
      get length() {
        return Object.keys(lsStore).length;
      },
      key: vi.fn((i: number) => Object.keys(lsStore)[i] ?? null),
    });
    pendingFrame = null;
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb: (time: number) => void) => {
        pendingFrame = cb;
        return 42;
      }),
    );
    vi.stubGlobal(
      'cancelAnimationFrame',
      vi.fn(() => {
        pendingFrame = null;
      }),
    );

    if (typeof globalThis.window === 'undefined') {
      (globalThis as Record<string, unknown>).window = {} as Window &
        typeof globalThis;
    }
    globalThis.window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      media: '',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ── Layer visibility ──────────────────────────────────

  describe('layer visibility', () => {
    it('loads defaults when localStorage has no data', () => {
      const { shell } = createShell();
      expect(shell.worldLayers).toEqual(DEFAULT_LAYER_VISIBILITY);
    });

    it('merges stored partial visibility over defaults', () => {
      lsStore[LS_SIM_LAYERS_KEY] = JSON.stringify({
        roads: false,
        trees: false,
      });

      const { shell } = createShell();
      expect(shell.worldLayers.roads).toBe(false);
      expect(shell.worldLayers.markings).toBe(true);
      expect(shell.worldLayers.trees).toBe(false);
      expect(shell.worldLayers.buildings).toBe(true);
    });

    it('persists visibility on change via toolbar callback', () => {
      const { shell, worldLayersToolbar } = createShell();

      let registeredCb: ((v: WorldLayerVisibility) => void) | null = null;
      const setChangeListener = worldLayersToolbar!
        .setChangeListener as ReturnType<typeof vi.fn>;
      expect(setChangeListener).toHaveBeenCalledTimes(1);
      registeredCb = setChangeListener.mock.calls[0][0];

      const newVis: WorldLayerVisibility = {
        ...DEFAULT_LAYER_VISIBILITY,
        roads: false,
        markings: false,
      };
      registeredCb!(newVis);

      expect(shell.worldLayers).toEqual(newVis);
      expect(localStorage.setItem).toHaveBeenCalledWith(
        LS_SIM_LAYERS_KEY,
        JSON.stringify(newVis),
      );
    });
  });

  // ── Construction ──────────────────────────────────────

  describe('construction', () => {
    it('acquires 2d rendering contexts from game, network, and camera canvases', () => {
      const { canvases } = createShell();
      expect(canvases.game.getContext).toHaveBeenCalledWith('2d');
      expect(canvases.network.getContext).toHaveBeenCalledWith('2d');
      expect(canvases.miniMap.getContext).not.toHaveBeenCalled();
      expect(canvases.camera.getContext).toHaveBeenCalledWith('2d');
    });

    it('wires world layers toolbar when present', () => {
      const { worldLayersToolbar } = createShell();
      expect(worldLayersToolbar!.hideItems).toHaveBeenCalled();
      expect(worldLayersToolbar!.setVisibility).toHaveBeenCalledWith(
        DEFAULT_LAYER_VISIBILITY,
      );
      expect(worldLayersToolbar!.setChangeListener).toHaveBeenCalled();
      expect(worldLayersToolbar!.setHeatmapChangeListener).toHaveBeenCalled();
    });

    it('handles missing world layers toolbar gracefully', () => {
      expect(() => createShell({ noWorldLayersToolbar: true })).not.toThrow();
    });

    it('wires viewport mode listener on toolbarPanel', () => {
      const { toolbars } = createShell();
      expect(toolbars.toolbarPanel.setViewportModeListener).toHaveBeenCalled();
    });
  });

  // ── Animation loop ────────────────────────────────────

  describe('animate()', () => {
    it('calls update() and draw() each frame with renderInterval=1', () => {
      const { shell, toolbars } = createShell();
      expect(toolbars.animationLoopToolbar.recordFrame).not.toHaveBeenCalled();

      shell.runAnimate(100);

      expect(shell.updateCalled).toBe(true);
      expect(shell.drawCalled).toBe(true);
      expect(shell.lastDrawTime).toBe(100);

      expect(toolbars.animationLoopToolbar.recordFrame).toHaveBeenCalledWith(
        true,
      );
    });

    it('throttles draw() when renderInterval > 1', () => {
      const { shell, toolbars } = createShell();
      // The user picks 3 on the toolbar; the shell's loop state follows.
      chooseRenderInterval(toolbars, 3);
      expect(shell.loopState.renderInterval).toBe(3);

      // Frame 0: framesSinceRender=0, render=0>=2=false, no draw
      shell.runAnimate(0);
      expect(shell.updateCalled).toBe(true);
      expect(shell.drawCalled).toBe(false);
      expect(toolbars.animationLoopToolbar.recordFrame).toHaveBeenCalledWith(
        false,
      );

      shell.updateCalled = false;

      // Frame 1: framesSinceRender=1, render=1>=2=false, no draw
      shell.runAnimate(1);
      expect(shell.updateCalled).toBe(true);
      expect(shell.drawCalled).toBe(false);
      expect(toolbars.animationLoopToolbar.recordFrame).toHaveBeenCalledWith(
        false,
      );

      shell.updateCalled = false;

      // Frame 2: framesSinceRender=2, render=2>=2=true, DRAW
      shell.runAnimate(2);
      expect(shell.updateCalled).toBe(true);
      expect(shell.drawCalled).toBe(true);
      expect(shell.lastDrawTime).toBe(2);
      expect(toolbars.animationLoopToolbar.recordFrame).toHaveBeenCalledWith(
        true,
      );
    });

    it('skips update() when isPaused() returns true', () => {
      const { shell } = createShell();
      shell.isPausedValue = true;

      shell.runAnimate(0);

      expect(shell.updateCalled).toBe(false);
    });

    it('calls onPausedRender on render frames while paused', () => {
      const { shell } = createShell();
      shell.isPausedValue = true;

      shell.runAnimate(0);

      expect(shell.onPausedRenderCalled).toBe(true);
    });

    it('schedules next frame via requestAnimationFrame', () => {
      const { shell } = createShell();
      shell.runAnimate(0);

      expect(requestAnimationFrame).toHaveBeenCalled();
      expect(shell.exposedLoop.running).toBe(true);
    });

    it('is idempotent: animate() on a running shell adds no frame and no loop', () => {
      const { shell } = createShell({ ShellClass: WorldShell });
      shell.runAnimate(0);
      const scheduled = vi.mocked(requestAnimationFrame).mock.calls.length;

      shell['animate'](1);
      shell['animate'](2);

      expect(shell.world.trafficManager.frameCount).toBe(1);
      expect(shell.worldDraws).toBe(1);
      expect(requestAnimationFrame).toHaveBeenCalledTimes(scheduled);
    });
  });

  // ── Loop state is owned by the shell, shown by the toolbar ──

  describe('loop state', () => {
    it('brings the toolbar in line with the loop state when it is wired', () => {
      const { toolbars } = createShell();
      const toolbar = toolbars.animationLoopToolbarMock;

      expect(toolbar.setPaused).toHaveBeenCalledWith(false);
      expect(toolbar.setRenderInterval).toHaveBeenCalledWith(1);
      expect(toolbar.setElapsedFrames).toHaveBeenCalledWith(0);
    });

    it('shows one draw interval in the bar and in the Settings menu', () => {
      const { shell, toolbars } = createShell();
      const settings = vi.mocked(toolbars.toolbarPanel);
      const bar = toolbars.animationLoopToolbarMock;

      settings.setRenderIntervalListener.mock.calls[0][0](4);
      expect(shell.loopState.renderInterval).toBe(4);
      expect(bar.setRenderInterval).toHaveBeenLastCalledWith(4);

      chooseRenderInterval(toolbars, 9);
      expect(shell.loopState.renderInterval).toBe(9);
      expect(settings.setRenderInterval).toHaveBeenLastCalledWith(9);
    });

    it('setPaused() / togglePause() change the state and the toolbar follows', () => {
      const { shell, toolbars } = createShell();
      const toolbar = toolbars.animationLoopToolbarMock;

      shell.setPaused(true);
      expect(shell.loopState.paused).toBe(true);
      expect(toolbar.setPaused).toHaveBeenLastCalledWith(true);

      shell.runAnimate(0);
      expect(shell.updateCalled).toBe(false);
      expect(shell.drawCalled).toBe(true);
      expect(shell.onPausedRenderCalled).toBe(true);

      shell.togglePause();
      expect(shell.loopState.paused).toBe(false);
      expect(toolbar.setPaused).toHaveBeenLastCalledWith(false);

      shell.runAnimate(1);
      expect(shell.updateCalled).toBe(true);
    });

    it('the toolbar pause button toggles the shell, not the toolbar', () => {
      const { shell, toolbars } = createShell();
      const toolbar = toolbars.animationLoopToolbarMock;
      const clickPause = toolbar.setPauseToggleListener.mock.calls[0][0];

      clickPause();
      expect(shell.loopState.paused).toBe(true);
      expect(toolbar.setPaused).toHaveBeenLastCalledWith(true);

      clickPause();
      expect(shell.loopState.paused).toBe(false);
      expect(toolbar.setPaused).toHaveBeenLastCalledWith(false);
    });

    it('counts elapsed frames while not paused and shows them on the toolbar', () => {
      const { shell, toolbars } = createShell();
      const toolbar = toolbars.animationLoopToolbarMock;

      for (let frame = 0; frame < 3; frame++) shell.runAnimate(frame);
      expect(shell.loopState.elapsedFrames).toBe(3);
      expect(toolbar.setElapsedFrames).toHaveBeenLastCalledWith(3);

      shell.setPaused(true);
      for (let frame = 3; frame < 10; frame++) shell.runAnimate(frame);
      expect(shell.loopState.elapsedFrames).toBe(3);
      expect(toolbar.setElapsedFrames).toHaveBeenLastCalledWith(3);
    });

    it('the toolbar reset button zeroes the elapsed frames', () => {
      const { shell, toolbars } = createShell();
      const toolbar = toolbars.animationLoopToolbarMock;
      for (let frame = 0; frame < 4; frame++) shell.runAnimate(frame);

      toolbar.setResetTimeListener.mock.calls[0][0]();

      expect(shell.loopState.elapsedFrames).toBe(0);
      expect(toolbar.setElapsedFrames).toHaveBeenLastCalledWith(0);
    });

    it('runs, pauses and throttles without an animation-loop toolbar', () => {
      const { shell } = createShell({ noLoopToolbar: true });

      shell.runAnimate(5);
      expect(shell.updateCalled).toBe(true);
      expect(shell.lastDrawTime).toBe(5);
      expect(shell.loopState.elapsedFrames).toBe(1);

      shell.updateCalled = false;
      shell.setPaused(true);
      shell.runAnimate(6);
      expect(shell.updateCalled).toBe(false);

      shell.togglePause();
      shell.loopState.renderInterval = 2;
      shell.drawCalled = false;
      shell.runAnimate(7);
      expect(shell.updateCalled).toBe(true);
      expect(shell.drawCalled).toBe(false);
      shell.runAnimate(8);
      expect(shell.drawCalled).toBe(true);
    });
  });

  // ── Blocking modal ────────────────────────────────────

  describe('switchWorld()', () => {
    /** A build the test finishes by hand. */
    function deferred(): { promise: Promise<void>; finish: () => void } {
      let finish = (): void => {};
      const promise = new Promise<void>((resolve) => (finish = resolve));
      return { promise, finish };
    }
    const settle = async (): Promise<void> => {
      for (let i = 0; i < 5; i++) await Promise.resolve();
    };

    it('builds the picked world through the host, then applies it', async () => {
      const build = deferred();
      const prebuildWorld = vi.fn(() => build.promise);
      const { shell } = createShell({ prebuildWorld });
      const picked = { graph: {} };
      const apply = vi.fn();

      shell.switchWorld(picked, apply);
      await settle();

      // The current world stays until the new one is built.
      expect(prebuildWorld).toHaveBeenCalledWith(picked);
      expect(apply).not.toHaveBeenCalled();

      build.finish();
      await settle();
      expect(apply).toHaveBeenCalledTimes(1);
      expect(apply.mock.calls[0][0]).toBe(picked);
    });

    it('passes "no world" (null) through', async () => {
      const { shell } = createShell();
      const apply = vi.fn();

      shell.switchWorld(null, apply);
      await settle();

      expect(apply).toHaveBeenCalledWith(null);
    });

    it('applies only the latest pick when builds overlap', async () => {
      const builds = [deferred(), deferred()];
      let call = 0;
      const { shell } = createShell({
        prebuildWorld: () => builds[call++].promise,
      });
      const first = { name: 'first' };
      const second = { name: 'second' };
      const apply = vi.fn();

      shell.switchWorld(first, apply);
      shell.switchWorld(second, apply);
      // The second build finishes first, then the first one.
      builds[1].finish();
      await settle();
      builds[0].finish();
      await settle();

      expect(apply).toHaveBeenCalledTimes(1);
      expect(apply.mock.calls[0][0]).toBe(second);
    });

    it('reports a failed build and leaves the current world alone', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { shell } = createShell({
        prebuildWorld: () => Promise.reject(new Error('boom')),
      });
      const apply = vi.fn();

      shell.switchWorld({ graph: {} }, apply);
      await settle();

      expect(apply).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalled();
      error.mockRestore();
    });
  });

  describe('useRealTimePacing()', () => {
    /** One second of 144 Hz frames after the loop's first two frames. */
    function runOneSecondAt144Hz(shell: TestShell): number {
      shell.runAnimate(0); // synchronous first frame
      shell.runAnimate(1000); // first animation frame: the pacing base
      const before = shell.updateCount;
      for (let k = 1; k <= 144; k++) shell.runAnimate(1000 + (k * 1000) / 144);
      return shell.updateCount - before;
    }

    it('is off by default: the simulation steps once per animation frame', () => {
      const { shell } = createShell();
      expect(shell.exposedLoop.stepRate).toBeNull();
      expect(runOneSecondAt144Hz(shell)).toBe(144);
    });

    it('steps SIMULATION_FPS times per second at any refresh rate', () => {
      const { shell } = createShell();
      shell.paceInRealTime();
      expect(shell.exposedLoop.stepRate).toBeCloseTo(SIMULATION_FPS, 10);
      expect(runOneSecondAt144Hz(shell)).toBe(SIMULATION_FPS);
    });

    it('counts the elapsed-time clock in steps, not display frames', () => {
      const { shell } = createShell();
      shell.paceInRealTime();
      runOneSecondAt144Hz(shell);
      // two start-up frames + one second of simulation
      expect(shell.loopState.elapsedFrames).toBe(SIMULATION_FPS + 2);
    });

    it('does not step while paused, and owes nothing afterwards', () => {
      const { shell } = createShell();
      shell.paceInRealTime();
      shell.runAnimate(0);
      shell.runAnimate(1000);
      shell.setPaused(true);
      const before = shell.updateCount;
      for (let k = 1; k <= 144; k++) shell.runAnimate(1000 + (k * 1000) / 144);
      expect(shell.updateCount).toBe(before);
      shell.setPaused(false);
      shell.runAnimate(2000 + 1000 / 60);
      expect(shell.updateCount).toBe(before + 1);
    });
  });

  describe('setModalOpen()', () => {
    it('holds update(), draw() and onPausedRender(); frames only size the layout', () => {
      const { shell } = createShell();
      const resizeLayout = vi
        .spyOn(shell, 'resizeLayout')
        .mockImplementation(() => {});

      shell.holdForModal(true);
      shell.setPaused(true);
      for (let frame = 0; frame < 3; frame++) shell.runAnimate(frame);

      expect(shell.updateCalled).toBe(false);
      expect(shell.drawCalled).toBe(false);
      expect(shell.onPausedRenderCalled).toBe(false);
      expect(resizeLayout).toHaveBeenCalledTimes(3);
      expect(shell.exposedLoop.running).toBe(true);

      shell.setPaused(false);
      shell.holdForModal(false);
      shell.runAnimate(3);
      expect(shell.updateCalled).toBe(true);
      expect(shell.drawCalled).toBe(true);
      expect(shell.lastDrawTime).toBe(3);
      expect(resizeLayout).toHaveBeenCalledTimes(3);
    });

    it('is idempotent: a modal re-opened while open needs one close', () => {
      const { shell } = createShell();
      vi.spyOn(shell, 'resizeLayout').mockImplementation(() => {});

      shell.holdForModal(true);
      shell.holdForModal(true);
      shell.holdForModal(false);
      expect(shell.exposedLoop.suspended).toBe(false);

      // A second close has nothing to release and unbalances nothing.
      shell.holdForModal(false);
      shell.holdForModal(true);
      expect(shell.exposedLoop.suspended).toBe(true);
    });

    it('pause() behind an open modal sizes the layout instead of drawing', () => {
      const { shell } = createShell();
      const resizeLayout = vi
        .spyOn(shell, 'resizeLayout')
        .mockImplementation(() => {});

      shell.holdForModal(true);
      shell.runAnimate(0);
      shell.pause();

      expect(shell.drawCalled).toBe(false);
      expect(resizeLayout).toHaveBeenCalledTimes(2);
      expect(shell.exposedLoop.running).toBe(false);
      expect(pendingFrame).toBeNull();
    });
  });

  // ── A frame that throws ───────────────────────────────

  describe('error containment', () => {
    class FailingShell extends TestShell {
      failure: Error | null = null;

      override update(): void {
        super.update();
        if (this.failure) throw this.failure;
      }
    }

    it('stops the loop and reports the error when update() throws', () => {
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      const { shell } = createShell({ ShellClass: FailingShell });
      shell.runAnimate(0);
      expect(shell.exposedLoop.running).toBe(true);

      const boom = new Error('update failed');
      shell.failure = boom;
      shell.drawCalled = false;
      const scheduled = vi.mocked(requestAnimationFrame).mock.calls.length;
      expect(() => shell.runAnimate(1)).not.toThrow();

      expect(shell.exposedLoop.running).toBe(false);
      expect(shell.exposedLoop.error).toBe(boom);
      // The frame ended at the throw and no successor was scheduled.
      expect(shell.drawCalled).toBe(false);
      expect(requestAnimationFrame).toHaveBeenCalledTimes(scheduled);
      // showPageError logs (and, in a browser, shows the banner).
      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith(
        'The simulation stopped on an error',
        boom,
      );
    });

    it('an error in the first, synchronous frame does not escape animate()', () => {
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      const { shell } = createShell({ ShellClass: FailingShell });
      shell.failure = new Error('first frame failed');

      expect(() => shell.runAnimate(0)).not.toThrow();

      expect(shell.exposedLoop.running).toBe(false);
      expect(requestAnimationFrame).not.toHaveBeenCalled();
      expect(consoleError).toHaveBeenCalledTimes(1);
    });
  });

  // ── Simulation time is owned by update(), not draw() ──

  describe('world time under the animation loop', () => {
    it('advances the light clock once per frame regardless of renderInterval', () => {
      const { shell, toolbars } = createShell({ ShellClass: WorldShell });
      chooseRenderInterval(toolbars, 5);
      const light = shell.world.markings[0] as Light;

      // 120 frames = 2 s of simulated time = the whole green phase, even
      // though the world is drawn only every 5th frame.
      for (let frame = 0; frame < 120; frame++) {
        shell.runAnimate(frame);
        expect(light.state).toBe('green');
      }
      expect(shell.world.trafficManager.frameCount).toBe(120);
      expect(shell.worldDraws).toBe(24);

      shell.runAnimate(120);
      expect(light.state).toBe('yellow');
    });

    it('freezes the light clock while paused, though the world still draws', () => {
      const { shell } = createShell({ ShellClass: WorldShell });
      const light = shell.world.markings[0] as Light;

      for (let frame = 0; frame < 30; frame++) shell.runAnimate(frame);
      expect(shell.world.trafficManager.frameCount).toBe(30);
      const state = light.state;

      shell.isPausedValue = true;
      for (let frame = 30; frame < 400; frame++) shell.runAnimate(frame);

      expect(shell.worldDraws).toBe(400);
      expect(shell.world.trafficManager.frameCount).toBe(30);
      expect(light.state).toBe(state);

      shell.isPausedValue = false;
      shell.runAnimate(400);
      expect(shell.world.trafficManager.frameCount).toBe(31);
    });

    it('pause() repaints without advancing the light clock', () => {
      vi.stubGlobal('cancelAnimationFrame', vi.fn());
      const { shell } = createShell({ ShellClass: WorldShell });
      shell.runAnimate(0);
      expect(shell.world.trafficManager.frameCount).toBe(1);

      shell.pause();
      shell.pause();

      expect(shell.worldDraws).toBe(3);
      expect(shell.world.trafficManager.frameCount).toBe(1);
    });
  });

  // ── drawNetworkVisualizer ─────────────────────────────

  describe('drawNetworkVisualizer()', () => {
    it('clears network canvas and draws when visualizer is enabled', () => {
      const { shell } = createShell();
      const clearSpy = vi.spyOn(shell.exposedNetworkCtx, 'clearRect');

      shell.drawNetworkVisualizer(42, {
        levels: [{ inputs: [1], outputs: [0], weights: [[0.5]], biases: [0] }],
      });

      expect(clearSpy).toHaveBeenCalled();

      clearSpy.mockRestore();
    });

    it('does nothing when showVisualizer is false', () => {
      const { shell, toolbars } = createShell();
      // The real element only has a getter; the mock's field is writable.
      const layoutToolbar: { showVisualizer: boolean } = toolbars.layoutToolbar;
      layoutToolbar.showVisualizer = false;

      const clearSpy = vi.spyOn(shell.exposedNetworkCtx, 'clearRect');
      shell.drawNetworkVisualizer(42, {} as NeuralNetwork);

      expect(clearSpy).not.toHaveBeenCalled();
      clearSpy.mockRestore();
    });

    it('clears canvas but does not draw when brain is falsy', () => {
      const { shell } = createShell();
      const clearSpy = vi.spyOn(shell.exposedNetworkCtx, 'clearRect');

      shell.drawNetworkVisualizer(42, null);

      expect(clearSpy).toHaveBeenCalled();
      clearSpy.mockRestore();
    });
  });

  describe('mini-map colours', () => {
    it('columns: green only where the mini-map floats over the map', () => {
      const { shell, toolbars } = createShell();
      const layoutToolbar: { showVisualizer: boolean } = toolbars.layoutToolbar;
      expect(shell.miniMapGreenPalette).toBe(false);
      layoutToolbar.showVisualizer = false;
      expect(shell.miniMapGreenPalette).toBe(true);
    });

    it('docked: the same whichever tab is open', () => {
      class DockedShell extends TestShell {
        protected override arrangement = 'docked' as const;
      }
      const { shell, toolbars } = createShell({ ShellClass: DockedShell });
      const layoutToolbar: { showVisualizer: boolean } = toolbars.layoutToolbar;
      for (const brainTabOpen of [true, false]) {
        layoutToolbar.showVisualizer = brainTabOpen;
        expect(shell.miniMapGreenPalette).toBe(false);
      }
    });
  });

  // ── World view (viewport, mini-map, camera) ───────────

  describe('world view', () => {
    type ListenerMock = ReturnType<typeof vi.fn>;
    interface ListenerTarget {
      addEventListener: ListenerMock;
      removeEventListener: ListenerMock;
    }

    /** Listeners added to a mock target and not removed again. */
    function liveListeners(target: unknown): number {
      const t = target as ListenerTarget;
      const live: [unknown, unknown][] = t.addEventListener.mock.calls.map(
        (call) => [call[0], call[1]],
      );
      for (const [type, handler] of t.removeEventListener.mock.calls) {
        const i = live.findIndex(([ty, h]) => ty === type && h === handler);
        if (i >= 0) live.splice(i, 1);
      }
      return live.length;
    }

    const graph = () => new Graph([], []);

    beforeEach(() => {
      // The viewport and the mini-map listen for mouseup on window.
      globalThis.window.addEventListener = vi.fn();
      globalThis.window.removeEventListener = vi.fn();
    });

    it('has no viewport, mini-map or camera before a world is opened', () => {
      const { shell } = createShell();

      expect(shell.viewport).toBeNull();
      expect(shell.miniMap).toBeNull();
      expect(shell.camera).toBeNull();
    });

    it('openWorldView builds the view on the page canvases', () => {
      const { shell, canvases } = createShell();

      const view = shell.openWorldView({
        graph: graph(),
        zoom: 3,
        offset: new Point(1, 2),
        cameraStart: { x: 0, y: 0, angle: 0 },
      });

      expect(shell.viewport).toBe(view.viewport);
      expect(shell.miniMap).toBe(view.miniMap);
      expect(shell.camera).toBe(view.camera);
      expect(view.viewport.canvas).toBe(canvases.game);
      expect(view.viewport.zoom).toBe(3);
      expect(view.viewport.offset).toEqual(new Point(1, 2));
      expect(view.camera).not.toBeNull();
    });

    it('opening the next world disposes the previous view', () => {
      const { shell, canvases } = createShell();
      const live = (): number =>
        liveListeners(canvases.game) +
        liveListeners(canvases.miniMap) +
        liveListeners(globalThis.window);
      const before = live();

      const first = shell.openWorldView({ graph: graph() });
      const afterOneWorld = live();
      expect(afterOneWorld).toBeGreaterThan(before);
      const disposeFirst = vi.spyOn(first, 'dispose');

      // Three more world loads (a world switch, a race restart, …).
      let current = first;
      for (let i = 0; i < 3; i++) {
        current = shell.openWorldView({ graph: graph() });
        expect(live()).toBe(afterOneWorld);
      }

      expect(disposeFirst).toHaveBeenCalledOnce();
      expect(shell.viewport).toBe(current.viewport);
      expect(shell.viewport).not.toBe(first.viewport);
    });

    it('the viewport-mode toggle reaches the current viewport only', () => {
      const { shell, toolbars } = createShell();
      const setMode = (
        toolbars.toolbarPanel.setViewportModeListener as ReturnType<
          typeof vi.fn
        >
      ).mock.calls[0][0] as (mode: 'mouse' | 'touchpad') => void;
      const first = shell.openWorldView({ graph: graph() });
      const second = shell.openWorldView({ graph: graph() });

      setMode('touchpad');

      expect(second.viewport.mode).toBe('touchpad');
      expect(first.viewport.mode).toBe('mouse');
    });
  });

  // ── Heatmap ───────────────────────────────────────────

  describe('heatmap', () => {
    it('recordHeatmap is no-op when heatmap is hidden', () => {
      const { shell } = createShell();
      const resetSpy = vi.spyOn(shell['heatmapGrid'], 'record');

      shell.recordHeatmap([]);

      expect(resetSpy).not.toHaveBeenCalled();
      resetSpy.mockRestore();
    });
  });

  // ── resetHeatmap ──────────────────────────────────────

  describe('resetHeatmap()', () => {
    it('delegates to heatmapGrid.reset', () => {
      const { shell } = createShell();
      const resetSpy = vi.spyOn(shell['heatmapGrid'], 'reset');

      shell.resetHeatmap();

      expect(resetSpy).toHaveBeenCalledOnce();
      resetSpy.mockRestore();
    });
  });
});
