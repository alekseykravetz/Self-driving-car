import { SimulatorShell } from '../core/simulatorShell.js';
import type { SimulatorPageHost } from '../views/simulatorPageHost.js';
import { SimpleTrainingStrategy } from './modes/simpleModeBehavior.js';
import { WorldTrainingStrategy } from './modes/worldModeBehavior.js';
import { wireMiniMapWheelZoom } from '../../mini-map/miniMap.js';
import type { TrainingPanelElement } from '../../ui/organisms/trainingPanel.js';
import type {
  TrainingInitModalElement,
  TrainingInitResult,
} from '../../ui/organisms/trainingInitModal.js';
import { KeyboardManager } from '../../input/keyboardManager.js';
import { zoomViewBindings } from '../../input/viewShortcuts.js';
import {
  driveKeyBindings,
  greenWaveBinding,
  visualizerDensityBinding,
} from '../../input/simulatorShortcuts.js';
import type { ShortcutsToolbarElement } from '../../ui/molecules/shortcutsToolbar.js';
import { StoreManager } from '../../store/storeManager.js';
import { CarLoader } from '../../car/loader/carLoader.js';
import {
  discardStoredPool,
  savePoolToStorage,
} from './genetics/storageManager.js';
import { Start } from '../../world/markings/start.js';
import { Target } from '../../world/markings/target.js';
import { Point } from '../../math/primitives/point.js';
import type { Segment } from '../../math/primitives/segment.js';
import type { Car } from '../../car/car.js';
import type { IWorld } from '../../world/types.js';
import { World } from '../../world/world.js';
import { Light } from '../../world/markings/light.js';
import { carAngleFromDirection } from '../../math/direction.js';
import { buildRoadBorders } from '../spatialGridUtils.js';

export class TrainingSimulator extends SimulatorShell {
  #strategy!: SimpleTrainingStrategy | WorldTrainingStrategy;
  #keyboardManager: KeyboardManager | null = null;
  world: IWorld | null = null;
  roadBorders: Point[][] | null = null;
  trainingManager!: TrainingPanelElement;
  protected initModal: TrainingInitModalElement | null = null;
  // While the init modal is open, the population (often thousands of cars) and
  // the full canvas/minimap/camera/pool-table redraw would otherwise keep
  // running behind it every animation frame, starving the main thread and
  // making the modal's own inputs feel laggy. Suspend both while it's shown.
  #modalOpen = false;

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

    this.trainingManager = document.querySelector(
      'training-panel',
    ) as TrainingPanelElement;
    this.toolbarPanel.setTrackingCarListener((index) => {
      const pool = this.trainingManager.bestPool;
      this.toolbarPanel.setTrackingCarDisplay(
        index,
        pool.length,
        pool[index]?.name,
      );
    });

    this.initModal = document.querySelector(
      'training-init-modal',
    ) as TrainingInitModalElement | null;

    const params = new URLSearchParams(window.location.search);
    if (params.get('mode') === 'simple') {
      this.#strategy = new SimpleTrainingStrategy(this);
      this.#strategy.init();
    } else {
      this.#strategy = new WorldTrainingStrategy(this);
      this.#strategy.init(null);
    }

    this.trainingManager.setNewTrainingHandler(() => this.openInitModal('new'));

    this.#initPauseToggleClicks();
    this.#initKeyboardManager();
    this.initModal?.setKeyboardManager(this.#keyboardManager);
    this.animate(0);
  }

  #initPauseToggleClicks(): void {
    const toggle = (e: MouseEvent) => {
      if (e.button !== 0) return;
      this.animationLoopToolbar.togglePause();
    };
    this.gameCanvas.addEventListener('click', toggle);
    this.cameraCanvas.addEventListener('click', toggle);
  }

  #initKeyboardManager(): void {
    const toolbar = document.querySelector(
      'shortcuts-toolbar',
    ) as ShortcutsToolbarElement | null;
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

  openInitModal(context: 'entry' | 'new'): void {
    const settings = this.trainingManager.getSettings();
    const defaults = {
      carCount: settings.carCount,
      poolSize: settings.poolSize,
      mutationRate: settings.mutationRate,
      idleRange: settings.idleRange,
      carConfig: this.trainingManager.getCarSettings(),
    };

    if (!this.initModal) {
      if (context === 'new') this.trainingManager.newTraining();
      else this.trainingManager.initializeCars();
      return;
    }

    this.#modalOpen = true;
    this.initModal.open({
      context,
      defaults,
      isWorldMode: !(this.#strategy instanceof SimpleTrainingStrategy),
      onStart: (result) => {
        this.#modalOpen = false;
        this.applyInitConfig(result);
      },
      onCancel: () => {
        this.#modalOpen = false;
        if (context === 'entry') this.trainingManager.initializeCars();
      },
    });
  }

  applyInitConfig(result: TrainingInitResult): void {
    this.trainingManager.setTrainingParams({
      carCount: result.carCount,
      poolSize: result.poolSize,
      mutationRate: result.mutationRate,
      idleRange: result.idleRange,
    });
    this.trainingManager.setCarSettings(result.carConfig);

    switch (result.brainSource) {
      case 'fresh':
        discardStoredPool();
        break;
      case 'pool':
        break;
      case 'selected': {
        const active = StoreManager.getActiveCars();
        const pool = CarLoader.allParamsMatch(active)
          ? active
          : active.slice(0, 1);
        savePoolToStorage(pool);
        break;
      }
    }

    this.trainingManager.newTraining();
  }

  getStartInfo(): { x: number; y: number; angle: number } {
    if (!this.world) {
      return { x: 100, y: 100, angle: 0 };
    }

    const startMarkings = this.world.markings.filter(
      (m): m is Start => m instanceof Start,
    );

    const startPoint = startMarkings.length
      ? startMarkings[0].center
      : new Point(100, 100);

    const direction = startMarkings.length
      ? startMarkings[0].directionVector
      : new Point(0, -1);

    const startAngle = carAngleFromDirection(direction);

    return { x: startPoint.x, y: startPoint.y, angle: startAngle };
  }

  updateRoadBorders(): void {
    if (!this.world) return;
    const bestCar = this.trainingManager.bestCar;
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
    return (
      this.trainingManager.bestPool[this.toolbarPanel.trackingCarIndex] ??
      bestCar
    );
  }

  getTrackTarget(bestCar: Car): Car | null {
    switch (this.toolbarPanel.trackingMode) {
      case 'none':
        return null;
      case 'best':
        return this.getBestTrackingCar(bestCar);
      case 'keys': {
        const keysCar = this.trainingManager.cars.find(
          (c) => c.type === 'KEYS',
        );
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
    this.trainingManager.updateDistance(distance);
    this.trainingManager.updateBestCarAndPool();
    const trackingIndex = this.toolbarPanel.trackingCarIndex;
    const trackingCar = this.trainingManager.bestPool[trackingIndex];
    this.toolbarPanel.setTrackingCarDisplay(
      trackingIndex,
      this.trainingManager.bestPool.length,
      trackingCar?.name,
    );
    this.trainingManager.updateStatsDisplay(
      aliveCount,
      deadCount,
      frozenCount,
      this.trainingManager.maxDistancePassed,
      this.trainingManager.bestCar?.speed ?? 0,
    );
  }

  resolveTrackTarget(): { bestCar: Car; trackTarget: Car | null } {
    const cars = this.trainingManager.cars;
    const bestCar = this.trainingManager.bestCar || cars[0];
    const trackTarget = this.getTrackTarget(bestCar);
    return { bestCar, trackTarget };
  }

  renderCameraView(
    bestCar: Car,
    opts?: { traffic?: Car[]; debugCtx?: CanvasRenderingContext2D },
  ): void {
    if (!this.layoutToolbar.showCameraView || !this.camera) return;

    const keysCar = this.trainingManager.cars.find((c) => c.type === 'KEYS');
    this.camera.render(this.cameraCtx, this.world!, {
      keyCar: keysCar || bestCar,
      bestCar: keysCar ? bestCar : undefined,
      cars: this.trainingManager.cars,
      showTrees: this.worldLayers.trees,
      showBuildings: this.worldLayers.buildings,
      ...opts,
    });
  }

  protected override isPaused(): boolean {
    return this.#modalOpen || super.isPaused();
  }

  protected update(): void {
    this.#strategy.update();
  }

  protected draw(time: number): void {
    if (this.#modalOpen) {
      // Keep the game canvas sized on first paint while the init modal blocks
      // the real draw, otherwise the flex layout collapses it to 0px width.
      this.resizeLayout();
      return;
    }
    this.#strategy.draw(time);
  }

  protected override onPausedRender(): void {
    if (this.#modalOpen) return;
    this.trainingManager.updateBestCarAndPool();
  }
}
