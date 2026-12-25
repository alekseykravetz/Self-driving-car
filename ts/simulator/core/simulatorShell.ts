import {
  isPhoneLayout,
  onPhoneLayoutChange,
} from '../../ui/atoms/breakpoint.js';
import type { PhoneNavElement } from '../../ui/molecules/phoneNav.js';
import { PhoneSheets } from '../../ui/organisms/phoneSheets.js';
import type { PhoneNavEntry } from '../../ui/organisms/phoneSheets.js';
import type { WorldLayerVisibility } from '../../world/types.js';
import { DEFAULT_LAYER_VISIBILITY } from '../../world/types.js';
import { NetworkVisualizer } from '../../neural-network/visualizer.js';
import type { Viewport } from '../../viewport/viewport.js';
import type { MiniMap } from '../../mini-map/miniMap.js';
import type { Camera } from '../../camera/camera.js';
import { createWorldView } from '../../viewport/worldView.js';
import type { WorldView, WorldViewOptions } from '../../viewport/worldView.js';
import type { WorldSetupElement } from '../../ui/organisms/worldSetup.js';
import type { LayoutToolbarElement } from '../../ui/molecules/layoutToolbar.js';
import type { AnimationLoopToolbarElement } from '../../ui/molecules/animationLoopToolbar.js';
import type { WorldLayersToolbarElement } from '../../ui/molecules/worldLayersToolbar.js';
import type { SimulatorPageHost } from '../views/simulatorPageHost.js';
import { LS_KEYS, readJson, writeJson } from '../../storage/localStore.js';
import {
  DOCKED_MINI_MAP_SIZE,
  resizeSimulatorLayout,
} from '../rendering/layoutManager.js';
import type {
  LayoutArrangement,
  SimulatorLayout,
} from '../rendering/layoutManager.js';
import type { NeuralNetwork } from '../../neural-network/network.js';
import { HeatmapGrid } from '../../math/heatmapGrid.js';
import { HeatmapRenderer } from '../../rendering/heatmapRenderer.js';
import { FrameLoop, LoopState } from '../../rendering/frameLoop.js';
import { SIMULATION_FPS } from '../../math/worldUnits.js';
import { requireById } from '../../ui/atoms/dom.js';
import { showPageError } from '../../ui/atoms/pageError.js';
import type { Car } from '../../car/car.js';
import type { VisibleWorldRect } from '../../math/primitives/rect.js';

/**
 * SimulatorShell — reusable scaffolding shared by every canvas-based simulator
 * (AI training Simulator, Live Traffic Jam simulator, …).
 *
 * It owns the generic, non-domain pieces that every simulator needs:
 *   - the four canvases + their 2D contexts (top-down game, 3D camera,
 *     neural-network visualizer, mini-map)
 *   - the per-world view (Viewport, MiniMap, Camera), built by
 *     `openWorldView()` and disposed when the next world replaces it
 *   - the shared `<world-setup>` / `<layout-toolbar>` element refs
 *   - the multi-panel responsive layout/resize wiring
 *   - the frame loop (`FrameLoop`) and its pacing state (`LoopState`: paused,
 *     render interval, elapsed frames). The `<animation-loop-toolbar>` only
 *     shows that state and reports clicks; the shell runs without it.
 *
 * Subclasses provide the domain behaviour by implementing `update()` and
 * `draw(time)` (and optionally `onPausedRender()`), then call
 * `this.animate(0)` once at the end of their constructor to start the loop.
 * A blocking modal calls `setModalOpen(true)` / `setModalOpen(false)`: while it
 * is open neither `update()` nor `draw()` runs.
 *
 * Physics/state always steps every animation frame via `update()`; the heavier
 * `draw()` pass is throttled to once per `loopState.renderInterval` frames so
 * very large populations keep stepping even when rendering dominates the frame
 * budget. A throw from either stops the loop and shows a page error.
 */

/** What the shell needs from the side panel of a docked page. */
export interface DockedPanel {
  readonly selectedTab: string;
  selectTab(tab: string): void;
  setTabChangeListener(listener: (tab: string) => void): void;
}

/** Load the persisted simulator layer visibility, merged over the defaults. */
function loadSimLayerVisibility(): WorldLayerVisibility {
  const stored = readJson<Partial<WorldLayerVisibility>>(
    LS_KEYS.simWorldLayers,
  );
  return { ...DEFAULT_LAYER_VISIBILITY, ...(stored ?? {}) };
}

/** Persist the simulator layer visibility preference. */
function saveSimLayerVisibility(v: WorldLayerVisibility): void {
  writeJson(LS_KEYS.simWorldLayers, v);
}

export abstract class SimulatorShell {
  gameCanvas: HTMLCanvasElement;
  gameCtx: CanvasRenderingContext2D;
  protected networkCanvas: HTMLCanvasElement;
  protected networkCtx: CanvasRenderingContext2D;
  protected networkVisualizer: NetworkVisualizer = new NetworkVisualizer();
  miniMapCanvas: HTMLCanvasElement;
  protected cameraCanvas: HTMLCanvasElement;
  cameraCtx: CanvasRenderingContext2D;

  // The current world's viewport, mini-map and camera. Replaced as a unit by
  // `openWorldView()`, which disposes the previous world's first.
  #worldView: WorldView | null = null;

  /**
   * How this page arranges its canvases (see `layoutManager.ts`); `null` = the
   * page sizes them itself (the race with a phone or a webcam).
   */
  protected arrangement: LayoutArrangement | null = null;
  /** Docked pages: with 3D large, show the map as a strip (simple road). */
  mapStrip: boolean = false;
  #phoneNav: PhoneNavElement | null = null;
  #phoneSheets: PhoneSheets | null = null;
  /** The side panel of a docked page. */
  #dockedPanel: DockedPanel | null = null;
  /** Where the canvases are; `null` before the first `resizeLayout()`. */
  #canvasLayout: SimulatorLayout | null = null;

  // Shared UI panels (custom elements present on every simulator page).
  toolbarPanel: WorldSetupElement;
  layoutToolbar: LayoutToolbarElement;
  // View of `loopState`; a page may omit it.
  #loopToolbar: AnimationLoopToolbarElement | null;

  // Per-layer visibility for the top-down 2D view and the 3D camera view.
  // Backed by the optional <world-layers-toolbar> and persisted to localStorage.
  worldLayers: WorldLayerVisibility = loadSimLayerVisibility();
  protected worldLayersToolbar: WorldLayersToolbarElement | null = null;

  // Pacing state of the loop: user pause, render interval, elapsed frames.
  // Owned here; the animation-loop toolbar reflects it.
  readonly loopState: LoopState = new LoopState();

  // Render throttle: physics runs every animation frame, the (heavier) render
  // pass only runs once per `loopState.renderInterval` frames.
  #framesSinceRender: number = 0;

  // The frame loop. `update()` is its step, so it never runs while the loop is
  // suspended; an exception in a frame stops the loop and is shown on the page.
  protected readonly loop: FrameLoop = new FrameLoop({
    step: () => this.#stepFrame(),
    render: (time) => this.#renderFrame(time),
    onError: (error) =>
      showPageError('The simulation stopped on an error', error),
  });
  // True while the page's blocking modal holds the loop suspended.
  #modalOpen: boolean = false;

  // Time-sliced world build of the page host, and the latest world pick (a
  // build that finishes after a newer pick is dropped).
  #prebuildWorld: (raw: unknown) => Promise<void>;
  #worldPick = 0;

  // Spatial congestion heatmap. Off by default; toggled via the 🌡️ button on
  // the <world-layers-toolbar> "Overlays" group. Recording and rendering are
  // both gated on the toggle so there is zero overhead when the overlay is
  // hidden. The state lives on the shell (not read live from the toolbar) so
  // `recordHeatmap`/`drawHeatmap` keep working even when the toolbar element is
  // absent.
  protected heatmapGrid: HeatmapGrid = new HeatmapGrid(150);
  protected heatmapRenderer: HeatmapRenderer = new HeatmapRenderer(
    this.heatmapGrid,
  );
  protected heatmapVisible: boolean = false;

  constructor(
    gameCanvas: HTMLCanvasElement,
    networkCanvas: HTMLCanvasElement,
    miniMapCanvas: HTMLCanvasElement,
    cameraCanvas: HTMLCanvasElement,
    host: SimulatorPageHost,
  ) {
    this.gameCanvas = gameCanvas;
    this.gameCtx = gameCanvas.getContext('2d')!;
    this.networkCanvas = networkCanvas;
    this.networkCtx = networkCanvas.getContext('2d')!;
    this.miniMapCanvas = miniMapCanvas;
    this.cameraCanvas = cameraCanvas;
    this.cameraCtx = cameraCanvas.getContext('2d')!;

    // Shared toolbar elements (injected via host to avoid direct DOM queries).
    this.toolbarPanel = host.toolbarPanel;
    this.layoutToolbar = host.layoutToolbar;
    this.#loopToolbar = host.animationLoopToolbar ?? null;
    this.#prebuildWorld = (raw) => host.prebuildWorld(raw);
    this.#wireLoopToolbar();
    this.worldLayersToolbar = host.worldLayersToolbar;
    if (this.worldLayersToolbar) {
      this.worldLayersToolbar.hideItems(); // no regeneration in simulators
      this.worldLayersToolbar.setVisibility(this.worldLayers);
      this.worldLayersToolbar.setChangeListener((v) => {
        this.worldLayers = v;
        saveSimLayerVisibility(v);
      });
      this.worldLayersToolbar.setHeatmapChangeListener((on) => {
        this.heatmapVisible = on;
        if (!on) this.resetHeatmap();
      });
    }

    // Keep the active viewport's wheel behavior in sync with the toolbar toggle
    this.toolbarPanel.setViewportModeListener((mode) =>
      this.viewport?.setMode(mode),
    );

    this.#wireNetworkInteractivity();

    this.#phoneNav = host.phoneNav ?? null;
    if (isPhoneLayout()) this.layoutToolbar.applyMobileDefaults();
    // The mini-map is on in a wide window and off on a phone, until the user
    // says otherwise: each layout keeps its own switch across a rotation.
    let otherMiniMap = isPhoneLayout();
    onPhoneLayoutChange(() => {
      const shown = this.layoutToolbar.showMiniMap;
      this.layoutToolbar.setMiniMapShown(otherMiniMap);
      otherMiniMap = shown;
      this.#syncNetworkShown();
    });
  }

  /** Top-down viewport of the current world; `null` before the first load. */
  get viewport(): Viewport | null {
    return this.#worldView?.viewport ?? null;
  }

  /** Mini-map of the current world; `null` before the first load. */
  get miniMap(): MiniMap | null {
    return this.#worldView?.miniMap ?? null;
  }

  /** 3D camera of the current world; `null` before the first load. */
  get camera(): Camera | null {
    return this.#worldView?.camera ?? null;
  }

  /**
   * Build the viewport, mini-map and camera for a newly loaded world, on this
   * page's game and mini-map canvases, and make them current. The previous
   * world's view is disposed first, so its input listeners stop handling the
   * shared canvases (a race restart or a world switch used to leave one more
   * live `Viewport` behind each time).
   */
  openWorldView(
    options: Omit<WorldViewOptions, 'gameCanvas' | 'miniMapCanvas'>,
  ): WorldView {
    this.#worldView?.dispose();
    // The mini-map takes its size from its canvas, once.
    if (this.arrangement === 'docked') {
      this.miniMapCanvas.width = DOCKED_MINI_MAP_SIZE;
      this.miniMapCanvas.height = DOCKED_MINI_MAP_SIZE;
    }
    this.#worldView = createWorldView({
      ...options,
      gameCanvas: this.gameCanvas,
      miniMapCanvas: this.miniMapCanvas,
    });
    return this.#worldView;
  }

  /**
   * Restrict the world-layers toolbar to just the heatmap overlay. Used by
   * simple-mode training, whose flat road has no per-layer content to toggle.
   * No-op when the page omits the toolbar (e.g. human-training).
   */
  showHeatmapLayerOnly(): void {
    this.worldLayersToolbar?.hideLayers();
  }

  /**
   * Connect the animation-loop toolbar as a view of `loopState`: its buttons
   * report here, and it is brought in line with the current state. No-op when
   * the page has no toolbar.
   */
  #wireLoopToolbar(): void {
    const toolbar = this.#loopToolbar;
    if (!toolbar) return;
    toolbar.setPauseToggleListener(() => this.togglePause());
    // Two views of one value: the bar's field and the Settings menu.
    const setRenderInterval = (interval: number): void => {
      this.loopState.renderInterval = interval;
      toolbar.setRenderInterval(interval);
      this.toolbarPanel.setRenderInterval(interval);
    };
    toolbar.setRenderIntervalListener(setRenderInterval);
    this.toolbarPanel.setRenderIntervalListener(setRenderInterval);
    toolbar.setResetTimeListener(() => {
      this.loopState.elapsedFrames = 0;
      toolbar.setElapsedFrames(0);
    });
    toolbar.setPaused(this.loopState.paused);
    setRenderInterval(this.loopState.renderInterval);
    toolbar.setElapsedFrames(this.loopState.elapsedFrames);
  }

  /**
   * Wire hover/click/keyboard interactivity for the neural-network visualizer.
   * Mouse coordinates are converted from client space to the canvas' internal
   * pixel space so hit-testing stays correct under CSS scaling.
   */
  #wireNetworkInteractivity(): void {
    const toCanvasCoords = (e: MouseEvent): { x: number; y: number } => {
      const rect = this.networkCanvas.getBoundingClientRect();
      const sx = rect.width ? this.networkCanvas.width / rect.width : 1;
      const sy = rect.height ? this.networkCanvas.height / rect.height : 1;
      return {
        x: (e.clientX - rect.left) * sx,
        y: (e.clientY - rect.top) * sy,
      };
    };

    this.networkCanvas.addEventListener('mousemove', (e) => {
      const { x, y } = toCanvasCoords(e);
      const interactive = this.networkVisualizer.setMouse(x, y);
      this.networkCanvas.style.cursor = interactive ? 'pointer' : 'default';
    });
    this.networkCanvas.addEventListener('mouseleave', () => {
      this.networkVisualizer.clearMouse();
      this.networkCanvas.style.cursor = 'default';
    });
    this.networkCanvas.addEventListener('click', (e) => {
      const { x, y } = toCanvasCoords(e);
      this.networkVisualizer.handleClick(x, y);
    });

    // `v` toggles the always-show-values density mode.
    // Routed through KeyboardManager in each subclass's #initKeyboardManager().
    // (The raw listener was removed when centralising key routing.)
  }

  /**
   * Resize the multi-panel canvas layout to the current window/panel state.
   * Called from the subclass draw pass (before the viewport reset).
   */
  resizeLayout(): void {
    const { arrangement } = this;
    if (!arrangement) return;
    this.#canvasLayout = resizeSimulatorLayout(
      {
        gameCanvas: this.gameCanvas,
        networkCanvas: this.networkCanvas,
        miniMapCanvas: this.miniMapCanvas,
        cameraCanvas: this.cameraCanvas,
      },
      {
        arrangement,
        mapStrip: this.mapStrip,
        showSidePanel: this.layoutToolbar.showSidePanel,
        controlsHidden: this.toolbarPanel.controlsHidden,
        showCamera: this.layoutToolbar.showCameraView,
        showNetwork: this.layoutToolbar.showVisualizer,
        showMiniMap: this.layoutToolbar.showMiniMap,
        layoutMode: this.layoutToolbar.layoutMode,
      },
      this.viewport,
    );
  }

  /**
   * Connect a docked page: the network is drawn only while the panel's Brain
   * tab is open, and the swap button works.
   */
  protected useDockedPanel(panel: DockedPanel): void {
    const { layoutToolbar } = this;
    layoutToolbar.useDockedLayout();
    this.#dockedPanel = panel;
    panel.setTabChangeListener(() => this.#syncNetworkShown());
    this.#syncNetworkShown();
    this.connectSwapButton();
  }

  /** The network is drawn while the Brain tab can be seen. */
  #syncNetworkShown(): void {
    const panel = this.#dockedPanel;
    if (!panel) return;
    const panelClosed =
      isPhoneLayout() && !!this.#phoneSheets && !this.#phoneSheets.panelOpen;
    this.layoutToolbar.setVisualizerShown(
      panel.selectedTab === 'brain' && !panelClosed,
    );
  }

  /**
   * Give the phone layout its bottom navigation. `panel` is the side panel the
   * entries with a `tab` open.
   */
  protected usePhoneNav(
    entries: readonly PhoneNavEntry[],
    panel: (DockedPanel & HTMLElement) | null = null,
  ): void {
    if (!this.#phoneNav) return;
    const element = panel?.matches('.side-panel')
      ? panel
      : panel?.querySelector<HTMLElement>('.side-panel');
    this.#phoneSheets = new PhoneSheets(
      this.#phoneNav,
      this.toolbarPanel,
      entries,
      panel && element
        ? { element, selectTab: (tab) => panel.selectTab(tab) }
        : null,
    );
    this.#phoneSheets.setPanelChangeListener(() => this.#syncNetworkShown());
    this.#syncNetworkShown();
  }

  /** Uncover the map on a phone, after a choice made in a sheet. */
  protected closePhoneSheets(): void {
    this.#phoneSheets?.close();
  }

  /** `#swapViewsBtn` on the small view makes it the large one. */
  protected connectSwapButton(): void {
    const { layoutToolbar } = this;
    requireById('swapViewsBtn', HTMLButtonElement).addEventListener(
      'click',
      () =>
        layoutToolbar.setLayoutMode(
          layoutToolbar.layoutMode === 'camera-big'
            ? 'topview-big'
            : 'camera-big',
        ),
    );
  }

  /** The map's scale label, beside the mini-map when that is in its corner. */
  drawScale(): void {
    this.viewport?.drawScaleIndicator(
      this.gameCtx,
      undefined,
      undefined,
      this.scaleLeft,
    );
  }

  /** False while the layout has no place for the map: no need to draw it. */
  get mapShown(): boolean {
    return this.#canvasLayout?.map !== null;
  }

  /** False while the 3D view is switched off or has no place. */
  get cameraShown(): boolean {
    return this.#canvasLayout
      ? this.#canvasLayout.camera !== null
      : this.layoutToolbar.showCameraView;
  }

  /** Left edge of the map's scale label, clear of a docked mini-map. */
  get scaleLeft(): number | undefined {
    return this.#canvasLayout?.scaleLeft;
  }

  /**
   * Whether the mini-map paints the map's green and grey. It is always black
   * with white roads, whichever tab of the panel is open.
   */
  readonly miniMapGreenPalette: boolean = false;

  /**
   * Record one frame of vehicle occupancy into the heatmap. No-op when the
   * heatmap toggle is off (zero overhead when hidden). Call from a subclass
   * `update()` with the cars currently in the simulation.
   */
  recordHeatmap(cars: Car[]): void {
    if (!this.heatmapVisible) return;
    this.heatmapGrid.record(
      cars.map((c) => ({ x: c.x, y: c.y, speed: c.speed, damaged: c.damaged })),
    );
  }

  /**
   * Paint the heatmap overlay on the game canvas. Call from a subclass
   * `draw()` after the world + cars are drawn, while the viewport transform is
   * still applied to `gameCtx`. No-op when the toggle is off.
   * @param visible - The frame's visible rectangle
   *   (`viewport.getVisibleBounds()`), the same one the world was drawn with.
   */
  drawHeatmap(visible: VisibleWorldRect): void {
    if (!this.heatmapVisible) return;
    this.heatmapRenderer.draw(this.gameCtx, visible);
  }

  /** Reset heatmap counters (call on simulation restart / world change). */
  resetHeatmap(): void {
    this.heatmapGrid.reset();
  }

  /**
   * Render the neural-network visualizer for the given brain into the network
   * canvas. No-op when the visualizer toggle is off or no brain is provided.
   */
  drawNetworkVisualizer(
    time: number,
    brain: NeuralNetwork | null | undefined,
    stateAware?: boolean,
    match?: (boolean | null)[],
  ): void {
    if (!this.layoutToolbar.showVisualizer) return;
    if (this.#canvasLayout?.network === null) return;
    this.networkCtx.clearRect(
      0,
      0,
      this.networkCanvas.width,
      this.networkCanvas.height,
    );
    if (brain) {
      this.networkVisualizer.draw(
        this.networkCtx,
        brain,
        time,
        stateAware,
        match,
      );
    }
  }

  /** Per-frame physics/state step. Runs every animation frame (unless paused). */
  protected abstract update(): void;

  /** Per-render draw pass. Throttled to once per `renderInterval` frames. */
  protected abstract draw(time: number): void;

  /** Whether the simulation step is currently paused by the user. */
  protected isPaused(): boolean {
    return this.loopState.paused;
  }

  /**
   * Pause or resume the simulation step. The loop keeps running and the
   * canvas keeps redrawing; the toolbar button follows.
   */
  setPaused(paused: boolean): void {
    this.loopState.paused = paused;
    this.#loopToolbar?.setPaused(paused);
  }

  /** Flip the user pause (toolbar button, canvas click). */
  togglePause(): void {
    this.setPaused(!this.loopState.paused);
  }

  /**
   * Hold the simulation while the page's blocking modal is open, and release
   * it when the modal closes. While held, `update()`, `draw()` and
   * `onPausedRender()` do not run; a frame only keeps the canvas layout sized
   * (so the flex layout does not collapse behind the modal). Idempotent in
   * both directions, so a modal re-opened while open still needs one close.
   */
  protected setModalOpen(open: boolean): void {
    if (open === this.#modalOpen) return;
    this.#modalOpen = open;
    if (open) this.loop.suspend();
    else this.loop.resume();
  }

  /**
   * Open a world the user picked on the page: build it in time slices behind
   * the progress overlay (the current world keeps running meanwhile), then
   * hand the same data to `apply`, whose `loadWorldOrEmpty(raw)` gets the
   * finished world at once. When the user picks again before a build is done,
   * only the latest pick is applied.
   */
  switchWorld<T extends object>(
    raw: T | null,
    apply: (raw: T | null) => void,
  ): void {
    const pick = ++this.#worldPick;
    void this.#prebuildWorld(raw)
      .then(() => {
        if (pick === this.#worldPick) apply(raw);
      })
      .catch((error: unknown) =>
        showPageError('The world could not be opened', error),
      );
  }

  /**
   * Run the simulation in real time — `SIMULATION_FPS` steps per second at
   * any display refresh rate — instead of one step per animation frame. For
   * the pages a human drives (Race, Human Backpropagation): at 144 Hz they
   * would otherwise run 2.4× too fast for the driver and report simulated
   * seconds. Training and traffic keep stepping once per frame.
   */
  protected useRealTimePacing(): void {
    this.loop.setStepRate(SIMULATION_FPS);
  }

  /**
   * Hook invoked on render frames while paused (the world is frozen but the
   * canvas still redraws). Default: no-op.
   */
  protected onPausedRender(): void {}

  /**
   * Start the frame loop, running the first frame right away so the page is
   * painted before the browser's next animation frame. Idempotent: a running
   * loop is left alone.
   */
  protected animate(time: number): void {
    this.loop.startNow(time);
  }

  /** Simulation half of a frame. The loop skips it while suspended. */
  #stepFrame(): void {
    if (!this.isPaused()) this.update();
  }

  /** Drawing half of a frame, throttled by the render interval. */
  #renderFrame(time: number): void {
    const state = this.loopState;
    const render = this.#framesSinceRender >= state.renderInterval - 1;
    this.#framesSinceRender = render ? 0 : this.#framesSinceRender + 1;

    if (render) {
      if (!this.loop.suspended && this.isPaused()) this.onPausedRender();
      this.#paint(time);
    }

    // The elapsed-time clock counts animation frames while not paused.
    if (!state.paused) {
      state.elapsedFrames++;
      this.#loopToolbar?.setElapsedFrames(state.elapsedFrames);
    }
    this.#loopToolbar?.recordFrame(render);
  }

  /** Draw — or, behind a blocking modal, only keep the layout sized. */
  #paint(time: number): void {
    if (this.loop.suspended) this.resizeLayout();
    else this.draw(time);
  }

  /**
   * Stop the frame loop and repaint once (the `?paused=1` test hook). Unlike
   * the user pause, no further frames run.
   */
  pause(): void {
    this.loop.stop();
    this.#paint(0);
  }
}
