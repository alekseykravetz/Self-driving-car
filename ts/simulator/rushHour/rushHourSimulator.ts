import { KeyboardManager } from '../../input/keyboardManager.js';
import { HeatmapRenderer } from '../../rendering/heatmapRenderer.js';
import { zoomViewBindings } from '../../input/viewShortcuts.js';
import { Point } from '../../math/primitives/point.js';
import type { VisibleWorldRect } from '../../math/primitives/rect.js';
import { mulberry32, parseSeed, scale } from '../../math/utils.js';
import type { XY } from '../../math/serialization.js';
import { LANE_WIDTH_PX, SIMULATION_FPS } from '../../math/worldUnits.js';
import { wireMiniMapWheelZoom } from '../../mini-map/miniMap.js';
import type { PlacedCar } from '../../simulation/flow/carPlacement.js';
import { roadNameOf } from '../../simulation/flow/roadNames.js';
import { compareRuns } from '../../simulation/flow/runComparison.js';
import type { RunComparison } from '../../simulation/flow/runComparison.js';
import { RushHourRun } from '../../simulation/flow/rushHourRun.js';
import type {
  RunRecord,
  RushHourSettings,
} from '../../simulation/flow/rushHourRun.js';
import type { JamPlace } from '../../simulation/flow/worstPlaces.js';
import { SPEED_BANDS } from '../../simulation/flow/speedBands.js';
import { StoreManager } from '../../store/storeManager.js';
import { optionalElement, requireElement } from '../../ui/atoms/dom.js';
import { ShortcutsToolbarElement } from '../../ui/molecules/shortcutsToolbar.js';
import {
  PROBLEM_TEXT,
  RushHourPanelElement,
} from '../../ui/organisms/rushHourPanel.js';
import type {
  RushHourOverlay,
  RushHourState,
} from '../../ui/organisms/rushHourPanel.js';
import { exitLetter } from '../../ui/organisms/rushHourExits.js';
import { loadWorldOrEmpty } from '../../world/loader/loadWorld.js';
import { Light } from '../../world/markings/light.js';
import type { World } from '../../world/world.js';
import { SimulatorShell } from '../core/simulatorShell.js';
import type { LayoutArrangement } from '../rendering/layoutManager.js';
import type { SimulatorPageHost } from '../views/simulatorPageHost.js';
import { CityPicture } from './cityPicture.js';
import { drawFlowCars } from './flowCarsRenderer.js';
import {
  drawClosedRoads,
  drawExitPins,
  drawPlacePins,
  drawRoadChanges,
  drawRoadSpeeds,
} from './jamRenderer.js';

/** How many times faster than real time the city runs at first. */
const DEFAULT_SPEED = 10;
/** The same morning every time, unless the address says `?seed=<n>`. */
const DEFAULT_SEED = 1;
/** Shows a few districts of a city at once (world px per screen px). */
const START_ZOOM = 15;
/** Shows a place of the list and the queue before it. */
const PLACE_ZOOM = 8;
const PLACES_LISTED = 8;
/** Milliseconds between two looks at where the time is lost. */
const JAMS_INTERVAL = 1000;
/** Screen pixels by which a press may miss a road. */
const PICK_REACH = 12;

/**
 * RushHourSimulator — the "Rush Hour" page: every house of a city sends its
 * cars to the nearest city exit at the same time.
 *
 * The cars have no brain. The model is `RushHourRun` (`ts/simulation/flow/`);
 * this class gives it time, draws it and connects the panel. The run waits
 * for the Start button, which is the shell's pause under another name, so the
 * playback bar and the panel always agree.
 */
export class RushHourSimulator extends SimulatorShell {
  protected override arrangement: LayoutArrangement = 'docked';
  #panel: RushHourPanelElement;
  #world!: World;
  #run!: RushHourRun;
  #lights: Light[] = [];
  #city!: CityPicture;
  #speed = DEFAULT_SPEED;
  #overlay: RushHourOverlay = 'none';
  #places: JamPlace[] = [];
  /** The link of the place the user went to; -1 = none. */
  #selectedPlace = -1;
  #jamsShownAt = 0;
  #seed: number;
  /** Closed roads, each by one of its links. */
  #closed: number[] = [];
  /** A press on the map closes or opens a road. */
  #isPicking = false;
  #exitPins: { point: XY; letter: string }[] = [];
  #kept: RunRecord | null = null;
  /** `null` = no other run was kept. */
  #comparison: RunComparison | null = null;

  constructor(
    gameCanvas: HTMLCanvasElement,
    networkCanvas: HTMLCanvasElement,
    miniMapCanvas: HTMLCanvasElement,
    cameraCanvas: HTMLCanvasElement,
    host: SimulatorPageHost,
  ) {
    super(gameCanvas, networkCanvas, miniMapCanvas, cameraCanvas, host);
    const params = new URLSearchParams(window.location.search);
    this.#seed = parseSeed(params.get('seed')) ?? DEFAULT_SEED;
    this.#panel = requireElement('rush-hour-panel', RushHourPanelElement);

    this.useRealTimePacing();
    this.#initToolbar();
    this.#initPanel();
    wireMiniMapWheelZoom(this.miniMapCanvas, () => this.miniMap);

    const storeWorld =
      StoreManager.getActiveWorld() ?? StoreManager.getEditorWorld();
    this.#loadWorld((storeWorld as World | null) ?? null);
    this.animate(0);
  }

  // ── Setup ────────────────────────────────────────────

  /** Without the tools that belong to cars with a brain or to the 3D view. */
  #initToolbar(): void {
    this.toolbarPanel.hideGroups(
      'car',
      'tracking-sep',
      'tracking',
      'borders-sep',
      'borders',
    );
    this.toolbarPanel.hideCameraDebug();
    this.layoutToolbar.hideCameraView();
    this.worldLayersToolbar?.hideOverlays();
    const toolbar = optionalElement(
      'shortcuts-toolbar',
      ShortcutsToolbarElement,
    );
    if (toolbar) new KeyboardManager(toolbar).setBindings(zoomViewBindings());

    this.toolbarPanel.configureSelectors({
      onWorldSelected: (entry) =>
        this.switchWorld((entry?.data as World) ?? null, (world) =>
          this.#loadWorld(world),
        ),
    });
    this.toolbarPanel.setControlsHiddenListener(() => {});
  }

  #initPanel(): void {
    const panel = this.#panel;
    this.useDockedPanel(panel);
    this.usePhoneNav(
      [
        { id: 'morning', icon: 'building', label: 'Settings', tab: 'morning' },
        { id: 'jams', icon: 'heatmap', label: 'Jams', tab: 'jams' },
        { id: 'legend', icon: 'car', label: 'Colours', tab: 'legend' },
        {
          id: 'start',
          icon: 'play',
          label: 'Run',
          primary: true,
          run: () => this.togglePause(),
        },
        {
          id: 'reset',
          icon: 'restart',
          label: 'Reset',
          run: () => this.#restart(),
        },
      ],
      panel,
    );
    panel.setMainActionListener(() => this.togglePause());
    panel.setResetListener(() => this.#restart());
    panel.setSettingsListener(() => this.#restart());
    panel.setSpeedListener((factor) => {
      this.#speed = factor;
      panel.setSpeed(factor);
    });
    panel.setSpeed(this.#speed);
    panel.setOverlayListener((overlay) => this.#setOverlay(overlay));
    panel.setOverlay(this.#overlay);
    panel.setPlaceListener((index) => this.#goToPlace(index));
    panel.setPickRoadListener(() => this.#setPicking(!this.#isPicking));
    panel.setOpenRoadListener((index) => this.#toggleRoad(this.#closed[index]));
    this.gameCanvas.addEventListener('click', (e) => this.#pickRoad(e));
    panel.setKeepListener(() => this.#keepRun(this.#run.record));
    panel.setForgetListener(() => this.#keepRun(null));
  }

  /** This page has no second view to swap with. */
  protected override connectSwapButton(): void {}

  #loadWorld(worldInfo: World | null): void {
    this.#world = loadWorldOrEmpty(worldInfo);
    // All of this belongs to the roads of the city before.
    this.#closed = [];
    this.#kept = null;
    this.#panel.forgetExitShares();
    this.#run = new RushHourRun(this.#world, this.#settings, () =>
      mulberry32(this.#seed),
    );
    this.#lights = this.#world.markings.filter(
      (marking): marking is Light => marking instanceof Light,
    );
    this.#city = new CityPicture(this.#world, this.#lights);
    this.openWorldView({
      graph: this.#world.graph,
      zoom: START_ZOOM,
      offset: scale(centreOf(this.#world), -1),
      viewportMode: this.toolbarPanel.viewportMode,
    });
    this.#showNewRun();
  }

  // ── The run ──────────────────────────────────────────

  get #settings(): RushHourSettings {
    return { ...this.#panel.settings, closedRoads: this.#closed };
  }

  #restart(): void {
    this.#run.restart(this.#settings);
    this.#showNewRun();
  }

  #showNewRun(): void {
    const { exits, buildingsLeftOut, problem, network } = this.#run;
    this.#exitPins = this.#run
      .exitPlans()
      .map(({ point }, i) => ({ point, letter: exitLetter(i) }));
    this.#panel.setExits(this.#run.exitPlans());
    this.#panel.setClosedRoads(
      this.#closed.map((link) => roadNameOf(network.links[link])),
    );
    this.setPaused(true);
    this.#selectedPlace = -1;
    this.#showLights();
    this.#panel.setPlan(
      this.#run.counts().total,
      exits,
      buildingsLeftOut,
      problem,
    );
  }

  /**
   * A finished run starts again. A world without a rush hour stays paused,
   * and says why: on a phone the panel that says so may be closed.
   */
  override setPaused(paused: boolean): void {
    const { problem } = this.#run;
    if (!paused && problem) alert(PROBLEM_TEXT[problem]);
    if (!paused && this.#run.isFinished) {
      this.#run.restart(this.#settings);
    }
    super.setPaused(paused || problem !== null);
    if (this.#run.hasStarted || !paused) this.#setPicking(false);
    this.#panel.setState(this.#state);
    this.#panel.setCounts(this.#run.counts());
    this.#showJams();
  }

  get #state(): RushHourState {
    if (this.#run.problem) return 'impossible';
    if (this.#run.isFinished) return 'finished';
    if (!this.isPaused()) return 'running';
    return this.#run.hasStarted ? 'paused' : 'ready';
  }

  protected update(): void {
    this.#world.update();
    this.#run.advance(this.#speed / SIMULATION_FPS);
    this.#showLights();
    if (this.#run.isFinished) this.setPaused(true);
  }

  /**
   * The lights of the run replace those of `TrafficManager`, where a light
   * that stands alone never turns red. After `world.update()`, which sets them.
   */
  #showLights(): void {
    const colors = this.#run.lightColors();
    this.#lights.forEach((light, index) => (light.state = colors[index]));
  }

  // ── Closed roads ─────────────────────────────────────

  #setPicking(isPicking: boolean): void {
    this.#isPicking = isPicking;
    this.#panel.setPickingRoad(isPicking);
    this.gameCanvas.style.cursor = isPicking ? 'crosshair' : '';
    // On a phone the panel covers the map.
    if (isPicking) this.closePhoneSheets();
  }

  #pickRoad(e: MouseEvent): void {
    if (!this.#isPicking || !this.viewport) return;
    const point = this.viewport.getMouse(e);
    const reach = Math.max(LANE_WIDTH_PX * 2, PICK_REACH * this.viewport.zoom);
    const link = this.#run.roadAt(point, reach);
    if (link !== undefined) this.#toggleRoad(link);
  }

  /** Closes a road, or opens it again. */
  #toggleRoad(link: number): void {
    this.#closed = this.#closed.includes(link)
      ? this.#closed.filter((other) => other !== link)
      : [...this.#closed, link];
    this.#restart();
  }

  // ── Comparing two runs ───────────────────────────────

  #keepRun(record: RunRecord | null): void {
    this.#kept = record;
    this.#showJams();
  }

  #compare(): void {
    const kept = this.#kept;
    const current = this.#run.record;
    this.#comparison =
      kept && kept.metrics !== current.metrics
        ? compareRuns(kept, current)
        : null;
    this.#panel.setKeptRun(
      kept && {
        settings: kept.settings,
        current: current.settings,
        comparison: this.#comparison,
      },
    );
    if (!this.#comparison && this.#overlay === 'change') {
      this.#setOverlay('none');
    }
  }

  #setOverlay(overlay: RushHourOverlay): void {
    this.#overlay = overlay;
    this.#panel.setOverlay(overlay);
  }

  // ── Jams ─────────────────────────────────────────────

  #showJams(): void {
    this.#jamsShownAt = performance.now();
    this.#places = this.#run.worstPlaces(PLACES_LISTED);
    this.#panel.setPlaces(this.#places, this.#selectedIndex);
    this.#compare();
    this.#panel.setHistory(
      this.#run.metrics.history,
      this.#comparison && this.#kept!.metrics.history,
    );
  }

  /** The list is sorted anew all the time: the place keeps its mark. */
  get #selectedIndex(): number {
    return this.#places.findIndex(({ link }) => link === this.#selectedPlace);
  }

  #goToPlace(index: number): void {
    const place = this.#places[index];
    if (!place || !this.viewport) return;
    this.#selectedPlace = place.link;
    this.viewport.recenterOn(new Point(place.point.x, place.point.y));
    this.viewport.zoom = Math.min(this.viewport.zoom, PLACE_ZOOM);
    this.#panel.setPlaces(this.#places, index);
    this.closePhoneSheets();
  }

  #drawOverlay(visible: VisibleWorldRect, zoom: number): void {
    const { placement, metrics, lostTime, network } = this.#run;
    if (this.#overlay === 'speed') {
      drawRoadSpeeds(this.gameCtx, placement, metrics, visible, zoom);
    } else if (this.#overlay === 'lost') {
      new HeatmapRenderer(lostTime, 'lostTime').draw(this.gameCtx, visible);
    } else if (this.#overlay === 'change' && this.#comparison) {
      drawRoadChanges(
        this.gameCtx,
        placement,
        network,
        this.#comparison.change,
        visible,
        zoom,
      );
    }
  }

  // ── Drawing ──────────────────────────────────────────

  protected draw(): void {
    const { viewport } = this;
    if (!viewport) return;
    this.resizeLayout();
    viewport.reset();
    const viewPoint = scale(viewport.getOffset(), -1);
    // The one visible rectangle of this frame.
    const visible = viewport.getVisibleBounds();

    this.#city.draw(this.gameCtx, {
      viewPoint,
      visible,
      zoom: viewport.zoom,
      renderRadius: viewport.getRenderRadius(),
      layers: this.worldLayers,
    });
    this.#drawOverlay(visible, viewport.zoom);
    drawClosedRoads(
      this.gameCtx,
      this.#closed.map((link) => this.#run.network.links[link].points),
      viewport.zoom,
    );
    drawFlowCars(this.gameCtx, this.#carsIn(visible), viewport.zoom);
    drawExitPins(this.gameCtx, this.#exitPins, viewport.zoom);
    drawPlacePins(
      this.gameCtx,
      this.#places.map(({ point }) => point),
      this.#selectedIndex,
      viewport.zoom,
    );
    this.drawScale();

    if (this.layoutToolbar.showMiniMap) {
      this.miniMap?.draw({
        viewPoint,
        cars: this.#carsIn(this.#miniMapBounds(viewPoint)).map(
          ({ x, y, band }) => ({
            x,
            y,
            damaged: false,
            color: SPEED_BANDS[band].color,
          }),
        ),
        mainViewportZoom: viewport.zoom,
        drawRoads: (...view) => this.#city.drawRoads(...view),
      });
    }
    this.#panel.setCounts(this.#run.counts());
    const isDue = performance.now() - this.#jamsShownAt >= JAMS_INTERVAL;
    if (isDue && !this.isPaused()) this.#showJams();
  }

  #carsIn(visible: VisibleWorldRect): PlacedCar[] {
    return this.#run.placement.carsIn(this.#run.engine, visible);
  }

  /** The part of the world the mini-map shows. */
  #miniMapBounds(viewPoint: Point): VisibleWorldRect {
    const reach =
      this.miniMapCanvas.width / 2 / (this.miniMap?.getScaler() ?? 1);
    return {
      minX: viewPoint.x - reach,
      minY: viewPoint.y - reach,
      maxX: viewPoint.x + reach,
      maxY: viewPoint.y + reach,
    };
  }
}

/** Where most houses stand: a map often reaches far beyond its city. */
function centreOf({ buildings, graph }: World): Point {
  const places = buildings.length
    ? buildings.map((building) => building.center)
    : graph.points;
  if (places.length === 0) return new Point(0, 0);
  const median = (values: number[]): number =>
    values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
  return new Point(
    median(places.map(({ x }) => x)),
    median(places.map(({ y }) => y)),
  );
}
