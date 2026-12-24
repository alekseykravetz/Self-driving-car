import { SimulatorShell } from '../core/simulatorShell.js';
import type { LayoutArrangement } from '../rendering/layoutManager.js';
import type { SimulatorPageHost } from '../views/simulatorPageHost.js';
import { SimpleTrainingStrategy } from './modes/simpleModeBehavior.js';
import { WorldTrainingStrategy } from './modes/worldModeBehavior.js';
import { wireMiniMapWheelZoom } from '../../mini-map/miniMap.js';
import { TrainingPanelElement } from '../../ui/organisms/trainingPanel.js';
import {
  optionalElement,
  requireById,
  requireElement,
} from '../../ui/atoms/dom.js';
import type { FreezeState } from '../../ui/organisms/worldSetup.js';
import { TrainingInitModalElement } from '../../ui/organisms/trainingInitModal.js';
import type { TrainingInitResult } from '../../ui/organisms/trainingInitModal.js';
import { KeyboardManager } from '../../input/keyboardManager.js';
import { zoomViewBindings } from '../../input/viewShortcuts.js';
import {
  driveKeyBindings,
  greenWaveBinding,
  visualizerDensityBinding,
} from '../../input/simulatorShortcuts.js';
import { ShortcutsToolbarElement } from '../../ui/molecules/shortcutsToolbar.js';
import { StoreManager } from '../../store/storeManager.js';
import { CarLoader } from '../../car/loader/carLoader.js';
import { downloadCarFiles } from '../../simulation/genetics/storageManager.js';
import {
  TrainingSession,
  resolveInitialTrainingConfig,
} from '../../simulation/genetics/trainingSession.js';
import { getWorldStartInfo } from '../../world/startInfo.js';
import type { StartInfo } from '../../world/startInfo.js';
import { Target } from '../../world/markings/target.js';
import { Point } from '../../math/primitives/point.js';
import { mulberry32, parseSeed, type RandomSource } from '../../math/utils.js';
import type { Segment } from '../../math/primitives/segment.js';
import type { Car } from '../../car/car.js';
import type { IWorld } from '../../world/types.js';
import { World } from '../../world/world.js';
import { Light } from '../../world/markings/light.js';
import { buildRoadBorders } from '../../simulation/spatialGridUtils.js';

/** What a training mode supplies when it starts the session. */
export interface TrainingModeHooks {
  evaluateFitness: (car: Car) => number;
  onCarsCreated: (cars: Car[]) => void;
}

/**
 * The pool table and the status dots are refreshed every this many frames
 * (about 4 times a second): the pool and best car are re-selected every
 * frame, but the DOM work is rate-limited.
 */
export const POOL_VIEW_REFRESH_INTERVAL = 15;

export class TrainingSimulator extends SimulatorShell {
  #strategy!: SimpleTrainingStrategy | WorldTrainingStrategy;
  #keyboardManager: KeyboardManager | null = null;
  world: IWorld | null = null;
  roadBorders: Point[][] | null = null;
  protected override arrangement: LayoutArrangement = 'docked';
  /** The population and the genetic step; created by `startSession()`. */
  session!: TrainingSession;
  /** The view of `session`: stats, pool table, parameter inputs. */
  #panel: TrainingPanelElement;
  #poolViewCounter = 0;
  // While the init modal is open, the population (often thousands of cars) and
  // the full canvas/minimap/camera/pool-table redraw would otherwise keep
  // running behind it every animation frame, starving the main thread and
  // making the modal's own inputs feel laggy. `setModalOpen()` suspends both
  // while it's shown.
  protected initModal: TrainingInitModalElement | null = null;

  /**
   * The run's random source when the page was opened with `?seed=<n>`:
   * initial brains, crossover, mutation and simple-mode traffic rows then
   * repeat from run to run. `undefined` (the default) means `Math.random`.
   */
  readonly rng: RandomSource | undefined;

  constructor(
    gameCanvas: HTMLCanvasElement,
    networkCanvas: HTMLCanvasElement,
    miniMapCanvas: HTMLCanvasElement,
    cameraCanvas: HTMLCanvasElement,
    host: SimulatorPageHost,
  ) {
    super(gameCanvas, networkCanvas, miniMapCanvas, cameraCanvas, host);

    // Scroll-to-zoom the mini-map (the main viewport already zooms on wheel).
    wireMiniMapWheelZoom(this.miniMapCanvas, () => this.miniMap);

    this.#panel = requireElement('training-panel', TrainingPanelElement);
    this.toolbarPanel.setTrackingCarListener((index) => {
      const pool = this.session.bestPool;
      this.toolbarPanel.setTrackingCarDisplay(
        index,
        pool.length,
        pool[index]?.name,
      );
    });

    this.initModal = optionalElement(
      'training-init-modal',
      TrainingInitModalElement,
    );

    const params = new URLSearchParams(window.location.search);
    const seed = parseSeed(params.get('seed'));
    this.rng = seed === null ? undefined : mulberry32(seed);
    if (params.get('mode') === 'simple') {
      this.#strategy = new SimpleTrainingStrategy(this);
      this.#strategy.init();
    } else {
      this.#strategy = new WorldTrainingStrategy(this);
      this.#strategy.init(null);
    }

    this.#initDockedLayout();
    this.#initHideControls();
    this.#initPauseToggleClicks();
    this.#initKeyboardManager();
    this.initModal?.setKeyboardManager(this.#keyboardManager);
    this.animate(0);
  }

  /** The network is drawn only while the panel's Brain tab is open. */
  #initDockedLayout(): void {
    const { layoutToolbar } = this;
    layoutToolbar.useDockedLayout();
    const showNetwork = (tab: string): void =>
      layoutToolbar.setVisualizerShown(tab === 'brain');
    this.#panel.setTabChangeListener(showNetwork);
    showNetwork(this.#panel.selectedTab);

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

  /** Hidden controls leave the map, the bar with Next gen, and the pool. */
  #initHideControls(): void {
    const { toolbarPanel } = this;
    toolbarPanel.setControlsHiddenListener((hidden) =>
      this.#panel.setPoolFloating(hidden),
    );
    toolbarPanel.setQuickAction('dna', 'Next gen');
    toolbarPanel.setQuickActionListener(() => this.#nextGeneration());
  }

  #initPauseToggleClicks(): void {
    const toggle = (e: MouseEvent) => {
      if (e.button !== 0) return;
      this.togglePause();
    };
    this.gameCanvas.addEventListener('click', toggle);
    this.cameraCanvas.addEventListener('click', toggle);
  }

  #initKeyboardManager(): void {
    const toolbar = optionalElement(
      'shortcuts-toolbar',
      ShortcutsToolbarElement,
    );
    if (!toolbar) return;
    this.#keyboardManager = new KeyboardManager(toolbar);
    this.#keyboardManager.setBindings([
      ...driveKeyBindings('the \u{1f3ae} user car'),
      greenWaveBinding({
        group: 'Traffic',
        onActivate: () => this.#enableGreenWave(),
        onDeactivate: () => this.#disableGreenWave(),
      }),
      // Shared Ctrl / Shift zoom-modifier indicators. Simple mode is a flat,
      // vertically-scrolling road where fine-zoom framing is not useful, so the
      // Shift key is hidden there.
      ...zoomViewBindings(!(this.#strategy instanceof SimpleTrainingStrategy)),
      visualizerDensityBinding(() => this.networkVisualizer.toggleDensity()),
    ]);
  }

  #enableGreenWave(): void {
    if (!this.world || !(this.world instanceof World)) return;
    for (const marking of this.world.markings) {
      if (marking instanceof Light) {
        this.world.trafficManager.overrideLight(marking, 'green');
      }
    }
  }

  #disableGreenWave(): void {
    if (!this.world || !(this.world instanceof World)) return;
    this.world.trafficManager.releaseAllOverrides();
  }

  /**
   * Create the session for this page. Called once by the mode strategy, which
   * knows what fitness means and what a new population needs.
   */
  startSession(hooks: TrainingModeHooks): void {
    const panel = this.#panel;

    // Prefill the car-config form from the stored pool, else the selected
    // store car(s). The actual pool seeding / brain source is decided
    // explicitly via the training-init modal, so this only mirrors values
    // into the inputs.
    const initial = resolveInitialTrainingConfig(
      panel.getCarSettings(),
      StoreManager.getActiveCars(),
    );
    if (initial.carConfig) panel.setCarSettings(initial.carConfig);
    if (initial.poolSize !== null) {
      panel.setTrainingParams({ poolSize: initial.poolSize });
    }

    this.session = new TrainingSession({
      evaluateFitness: hooks.evaluateFitness,
      onCarsCreated: hooks.onCarsCreated,
      getStartInfo: () => this.getStartInfo(),
      settings: panel.getSettings(),
      carConfig: panel.getCarSettings(),
      rng: this.rng,
    });

    panel.setNextGenerationListener(() => this.#nextGeneration());
    panel.setNewTrainingListener(() => this.openInitModal('new'));
    panel.setSaveListener(() => this.#savePool());
    panel.setDiscardListener(() => {
      this.session.discardPool();
      this.#renderPoolNow();
    });
    panel.setIdleToggleListener(() =>
      this.#setFreeze({
        enabled: !this.session.idleEnabled,
        range: this.session.settings.idleRange,
      }),
    );
    this.toolbarPanel.setFreezeListener((state) => this.#setFreeze(state));
    this.#setFreeze({
      enabled: this.session.idleEnabled,
      range: this.session.settings.idleRange,
    });
    panel.setSettingsChangeListener((settings) => {
      this.session.setSettings(settings);
      // A phone has no Settings menu and edits the distance in the panel.
      this.toolbarPanel.setFreeze({
        enabled: this.session.idleEnabled,
        range: settings.idleRange,
      });
    });
    // An edited car waits in the form until the user restarts with it.
    panel.setCarConfigChangeListener(() => {
      this.#syncCarPending();
      this.#renderPoolNow();
    });
    panel.setCarConfigApplyListener(() => this.#newTraining());
    panel.setCarConfigUndoListener(() => {
      panel.setCarSettings(this.session.carConfig);
      this.#syncCarPending();
      this.#renderPoolNow();
    });
  }

  /** Freeze the cars far behind the best one: the session and both views. */
  #setFreeze(state: FreezeState): void {
    this.session.idleEnabled = state.enabled;
    this.#panel.setIdleEnabled(state.enabled);
    this.#panel.setTrainingParams({ idleRange: state.range });
    this.session.setSettings(this.#panel.getSettings());
    this.toolbarPanel.setFreeze(state);
  }

  /**
   * The panel's inputs are the source of the settings: copy them in. Not the
   * car: the pool's brains belong to the car that is running, so an edited one
   * is taken over only when the population starts again (`#takeCarFromPanel`).
   */
  #syncSettingsFromPanel(): void {
    this.session.setSettings(this.#panel.getSettings());
  }

  #takeCarFromPanel(): void {
    this.session.setCarConfig(this.#panel.getCarSettings());
    this.#syncCarPending();
  }

  /**
   * Both sides were read from the form, so they are compared exactly.
   * (`CarLoader.compareCarParams` leaves out the physics model.)
   */
  get #carIsPending(): boolean {
    return (
      JSON.stringify(this.#panel.getCarSettings()) !==
      JSON.stringify(this.session.carConfig)
    );
  }

  #syncCarPending(): void {
    this.#panel.setCarConfigPending(this.#carIsPending);
  }

  #nextGeneration(): void {
    this.#syncSettingsFromPanel();
    this.#panel.clearPoolSelection();
    this.session.nextGeneration();
  }

  #newTraining(): void {
    this.#syncSettingsFromPanel();
    this.#takeCarFromPanel();
    this.#panel.clearPoolSelection();
    this.session.newTraining();
  }

  /** The first population of the page. */
  #initializeCars(): void {
    this.#takeCarFromPanel();
    this.session.initializeCars();
  }

  #savePool(): void {
    this.#syncSettingsFromPanel();
    const { persistFailed, selected } = this.session.save(
      this.#panel.selectedPoolIndices,
    );
    if (persistFailed) {
      alert(
        'Could not save the pool: browser storage is full or unavailable. ' +
          'Select the cars in the pool table and save again to download them as .car files.',
      );
    }
    // Download .car files only for selected pool cars
    downloadCarFiles(selected);
    // Reflect the new storage state immediately (the per-frame refresh is
    // throttled and is paused while training is paused).
    this.#renderPoolNow();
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

  /** Re-render the pool table and status dots now (bypasses the throttle). */
  #renderPoolNow(): void {
    this.#poolViewCounter = 0;
    this.#panel.renderPool({
      rows: this.session.poolRows(),
      storedPool: this.session.storedPool(),
      poolSize: this.session.settings.poolSize,
      carConfig: this.#panel.getCarSettings(),
    });
  }

  /** Re-select the pool every frame; refresh its view every 15th. */
  #updateBestCarAndPool(): void {
    this.session.updateBestCarAndPool();
    if (++this.#poolViewCounter >= POOL_VIEW_REFRESH_INTERVAL) {
      this.#renderPoolNow();
    }
  }

  openInitModal(context: 'entry' | 'new'): void {
    this.#syncSettingsFromPanel();
    const settings = this.session.settings;
    const defaults = {
      carCount: settings.carCount,
      poolSize: settings.poolSize,
      mutationRate: settings.mutationRate,
      idleRange: settings.idleRange,
      carConfig: this.#panel.getCarSettings(),
    };

    if (!this.initModal) {
      if (context === 'new') this.#newTraining();
      else this.#initializeCars();
      return;
    }

    this.setModalOpen(true);
    this.initModal.open({
      context,
      defaults,
      // An edited car is what a fresh start is for; else the default car.
      freshCarConfig: this.#carIsPending ? defaults.carConfig : undefined,
      isWorldMode: !(this.#strategy instanceof SimpleTrainingStrategy),
      onStart: (result) => {
        this.setModalOpen(false);
        this.applyInitConfig(result);
      },
      onCancel: () => {
        this.setModalOpen(false);
        if (context === 'entry') {
          this.#syncSettingsFromPanel();
          this.#initializeCars();
        }
      },
    });
  }

  applyInitConfig(result: TrainingInitResult): void {
    this.#panel.setTrainingParams({
      carCount: result.carCount,
      poolSize: result.poolSize,
      mutationRate: result.mutationRate,
    });
    this.#setFreeze({
      enabled: this.session.idleEnabled,
      range: result.idleRange,
    });
    this.#panel.setCarSettings(result.carConfig);

    switch (result.brainSource) {
      case 'fresh':
        this.session.discardPool();
        break;
      case 'pool':
        break;
      case 'selected': {
        const active = StoreManager.getActiveCars();
        const pool = CarLoader.allParamsMatch(active)
          ? active
          : active.slice(0, 1);
        this.session.storePool(pool);
        break;
      }
    }

    this.#newTraining();
  }

  getStartInfo(): StartInfo {
    return getWorldStartInfo(this.world);
  }

  updateRoadBorders(): void {
    if (!this.world) return;
    const bestCar = this.session.bestCar;
    const target = this.world.markings.find(
      (m): m is Target => m instanceof Target,
    );
    if (target && bestCar) {
      this.world.generateCorridor(
        new Point(bestCar.x, bestCar.y),
        target.center,
      );
      const corridor = this.world.corridors[0] ?? null;
      this.roadBorders = corridor
        ? corridor.borders.map((s: Segment): [Point, Point] => [s.p1, s.p2])
        : null;
    } else {
      this.roadBorders = buildRoadBorders(this.world);
    }
  }

  getBestTrackingCar(bestCar: Car): Car {
    return this.session.bestPool[this.toolbarPanel.trackingCarIndex] ?? bestCar;
  }

  getTrackTarget(bestCar: Car): Car | null {
    switch (this.toolbarPanel.trackingMode) {
      case 'none':
        return null;
      case 'best':
        return this.getBestTrackingCar(bestCar);
      case 'keys': {
        const keysCar = this.session.cars.find((c) => c.type === 'KEYS');
        return keysCar || bestCar;
      }
    }
  }

  snapCameraToStart(): void {
    if (this.camera) {
      this.camera.simpleMove(this.getStartInfo());
    }
  }

  updateTrainingMetrics(
    distance: number,
    aliveCount: number,
    deadCount: number,
    frozenCount: number,
  ): void {
    const session = this.session;
    session.updateDistance(distance);
    this.#updateBestCarAndPool();
    const trackingIndex = this.toolbarPanel.trackingCarIndex;
    const trackingCar = session.bestPool[trackingIndex];
    this.toolbarPanel.setTrackingCarDisplay(
      trackingIndex,
      session.bestPool.length,
      trackingCar?.name,
    );
    this.#panel.renderStats({
      iteration: session.iteration,
      alive: aliveCount,
      dead: deadCount,
      frozen: frozenCount,
      maxDistance: session.maxDistancePassed,
      bestSpeed: session.bestCar?.speed ?? 0,
    });
  }

  resolveTrackTarget(): { bestCar: Car; trackTarget: Car | null } {
    const cars = this.session.cars;
    const bestCar = this.session.bestCar || cars[0];
    const trackTarget = this.getTrackTarget(bestCar);
    return { bestCar, trackTarget };
  }

  renderCameraView(
    bestCar: Car,
    opts?: { traffic?: Car[]; debugCtx?: CanvasRenderingContext2D },
  ): void {
    if (!this.cameraShown || !this.camera) return;

    const keysCar = this.session.cars.find((c) => c.type === 'KEYS');
    this.camera.render(this.cameraCtx, this.world!, {
      keyCar: keysCar || bestCar,
      bestCar: keysCar ? bestCar : undefined,
      cars: this.session.cars,
      showTrees: this.worldLayers.trees,
      showBuildings: this.worldLayers.buildings,
      ...opts,
    });
  }

  protected update(): void {
    this.#strategy.update();
  }

  protected draw(time: number): void {
    this.#strategy.draw(time);
  }

  protected override onPausedRender(): void {
    this.#updateBestCarAndPool();
  }
}
