import type { TrainingSimulator } from '../trainingSimulator.js';
import { SpatialHashGrid } from '../../../math/spatialGrid.js';
import type { GridSegment } from '../../../math/spatialGrid.js';
import { TrafficControlGrid } from '../../../math/trafficControlGrid.js';
import type { BorderMode } from '../../types.js';
import type { Car } from '../../../car/car.js';
import type { SensorTrafficControl } from '../../../car/sensors/sensor.js';
import type { Segment } from '../../../math/primitives/segment.js';
import type { Point } from '../../../math/primitives/point.js';
import type { World } from '../../../world/world.js';
import { Viewport } from '../../../viewport/viewport.js';
import { MiniMap } from '../../../mini-map/miniMap.js';
import { Camera } from '../../../camera/camera.js';
import { StoreManager } from '../../../store/storeManager.js';
import { loadWorldOrEmpty } from '../../../world/loader/loadWorld.js';
import { queryBordersNearCar } from '../../spatialGridUtils.js';
import {
  buildTrafficControls,
  queryTrafficControlsNearCar,
} from '../../trafficControlUtils.js';
import { handleCollisionWithRoadBorders } from './borderCollision.js';
import { drawSimulatorCars } from '../simulatorCarDrawPlan.js';
import { scale } from '../../../math/utils.js';

export function updateWorldCars(
  cars: Car[],
  borderGrid: SpatialHashGrid,
  trafficGrid: TrafficControlGrid,
  borderMode: BorderMode,
  collisionBorders: Segment[],
  bestCar: Car,
  idleEnabled: boolean,
  idleRange: number,
): { aliveCount: number; deadCount: number; frozenCount: number } {
  let aliveCount = 0;
  let deadCount = 0;
  let frozenCount = 0;

  for (let i = 0; i < cars.length; i++) {
    const car = cars[i];

    if (car.damaged && borderMode !== 'collision') {
      deadCount++;
      continue;
    }

    if (
      idleEnabled &&
      car !== bestCar &&
      bestCar.fitness - car.fitness > idleRange &&
      !(car.damaged && borderMode === 'collision')
    ) {
      frozenCount++;
      continue;
    }

    if (car.damaged && borderMode === 'collision') {
      handleCollisionWithRoadBorders(car, collisionBorders);
    }

    let bordersForUpdate: Point[][] = [];
    if (borderMode !== 'none') {
      bordersForUpdate = queryBordersNearCar(borderGrid, car);
    }

    const trafficControls: SensorTrafficControl[] = car.sensor?.stateAware
      ? queryTrafficControlsNearCar(trafficGrid, car)
      : [];

    car.update(bordersForUpdate, trafficControls, []);
    aliveCount++;
  }

  return { aliveCount, deadCount, frozenCount };
}

export class WorldTrainingStrategy {
  #parent: TrainingSimulator;
  #borderGrid: SpatialHashGrid = new SpatialHashGrid(150);
  #trafficGrid: TrafficControlGrid = new TrafficControlGrid(150);
  // The training world graph is static, so its O(n) hash is computed once at
  // load and reused every frame instead of recomputing it in each draw.
  #worldGraphHash: string | null = null;

  constructor(parent: TrainingSimulator) {
    this.#parent = parent;
  }

  init(_worldInfo: World | null): void {
    this.#parent.toolbarPanel.configureSelectors({
      carMode: 'multi',
      onWorldSelected: (entry) =>
        this.initializeSimulator((entry?.data as World) ?? null),
    });

    this.#parent.trainingManager.configure({
      evaluateFitness: (car: Car) => car.fitness,
      getStartInfo: () => this.#parent.getStartInfo(),
      onCarsCreated: () => {
        this.#parent.updateRoadBorders();
        this.#rebuildGrid();
        this.#parent.snapCameraToStart();
        this.#parent.animationLoopToolbar.setPaused(false);
        this.#parent.resetHeatmap();
      },
    });

    const storeWorld =
      StoreManager.getActiveWorld() ?? StoreManager.getEditorWorld();
    this.initializeSimulator((storeWorld as World | null) ?? null);
    this.#parent.openInitModal('entry');
  }

  initializeSimulator(worldInfo: World | null): void {
    this.#parent.world = loadWorldOrEmpty(worldInfo);
    this.#worldGraphHash = this.#parent.world.graph.hash();

    this.#parent.viewport = new Viewport(
      this.#parent.gameCanvas,
      this.#parent.world.zoom,
      this.#parent.world.offset,
    );
    this.#parent.viewport.setMode(this.#parent.toolbarPanel.viewportMode);
    this.#parent.miniMap = new MiniMap(
      this.#parent.miniMapCanvas,
      this.#parent.world.graph,
      this.#parent.miniMapCanvas.width,
    );
    this.#parent.miniMap.setOnRecenter((p) =>
      this.#parent.viewport?.recenterOn(p),
    );
    this.#parent.miniMap.enableInput();

    const startInfo = this.#parent.getStartInfo();
    this.#parent.camera = new Camera(startInfo);

    this.#parent.updateRoadBorders();
    this.#rebuildGrid();
    this.#parent.resetHeatmap();
  }

  #rebuildGrid(): void {
    this.#borderGrid.build((this.#parent.roadBorders ?? []) as GridSegment[]);
    if (this.#parent.world) {
      this.#trafficGrid.rebuild(buildTrafficControls(this.#parent.world));
    } else {
      this.#trafficGrid.rebuild([]);
    }
  }

  update(): void {
    // One world step per simulation step (traffic-light clock).
    this.#parent.world?.update();

    const cars = this.#parent.trainingManager.cars;
    const bestCar = this.#parent.trainingManager.bestCar;

    if (
      !cars.length ||
      !this.#parent.world ||
      !this.#parent.viewport ||
      !this.#parent.miniMap ||
      !this.#parent.roadBorders ||
      !bestCar
    ) {
      return;
    }

    const corridor = this.#parent.world.corridors[0] ?? null;
    const collisionBorders: Segment[] = corridor
      ? corridor.skeleton
      : [
          ...this.#parent.world.roadBorders,
          ...this.#parent.world.separatorBorders,
        ];
    const { idleRange } = this.#parent.trainingManager.getSettings();
    const { aliveCount, deadCount, frozenCount } = updateWorldCars(
      cars,
      this.#borderGrid,
      this.#trafficGrid,
      this.#parent.toolbarPanel.borderMode,
      collisionBorders,
      bestCar,
      this.#parent.trainingManager.idleEnabled,
      idleRange,
    );

    const bestFitness = Math.round(bestCar.fitness);
    this.#parent.updateTrainingMetrics(
      bestFitness,
      aliveCount,
      deadCount,
      frozenCount,
    );

    this.#parent.recordHeatmap(cars);

    const currentBestCar = this.#parent.trainingManager.bestCar || bestCar;
    const trackTarget = this.#parent.getTrackTarget(currentBestCar);

    if (trackTarget) {
      this.#parent.viewport.offset.x = -trackTarget.x;
      this.#parent.viewport.offset.y = -trackTarget.y;
    }

    if (trackTarget && this.#parent.camera) {
      this.#parent.camera.move(trackTarget);
    }
  }

  draw(time: number): void {
    const cars = this.#parent.trainingManager.cars;
    const bestCar = this.#parent.trainingManager.bestCar;

    // Size the canvas layout first so the game canvas has a valid width even
    // before any cars are spawned (e.g. an idle/paused page on first load).
    this.#parent.resizeLayout();

    if (
      !cars.length ||
      !this.#parent.world ||
      !this.#parent.viewport ||
      !this.#parent.miniMap ||
      !this.#parent.roadBorders ||
      !bestCar
    ) {
      return;
    }

    this.#parent.viewport.reset();
    const viewPoint = scale(this.#parent.viewport.getOffset(), -1);

    this.#parent.world.draw(this.#parent.gameCtx, {
      viewPoint,
      showStartMarkings: false,
      layers: this.#parent.worldLayers,
      screenBounds: this.#parent.viewport.getVisibleBounds(),
      renderRadius: this.#parent.viewport.getRenderRadius(),
      graphHash: this.#worldGraphHash ?? undefined,
    });
    this.#parent.viewport.drawScaleIndicator(this.#parent.gameCtx);

    // Cull cars around the tracked view centre (which follows the key car when
    // tracking keys), not the best car — otherwise cars near the key car but
    // far from the best car vanish while you drive it.
    const viewportTop = viewPoint.y - this.#parent.gameCanvas.height * 2;
    const viewportBottom = viewPoint.y + this.#parent.gameCanvas.height * 2;
    const viewportLeft = viewPoint.x - this.#parent.gameCanvas.width * 2;
    const viewportRight = viewPoint.x + this.#parent.gameCanvas.width * 2;
    const settings = this.#parent.trainingManager.getSettings();
    const drawMasks = settings.carCount <= 5000;

    const trackingKeys = this.#parent.toolbarPanel.trackingMode === 'keys';
    const keysCar = trackingKeys
      ? cars.find((c) => c.type === 'KEYS')
      : undefined;
    const trackedCar = keysCar ?? this.#parent.getBestTrackingCar(bestCar);

    drawSimulatorCars(
      this.#parent.gameCtx,
      cars,
      this.#parent.trainingManager.bestPool,
      viewportTop,
      viewportBottom,
      drawMasks,
      'gold',
      this.#parent.trainingManager.prevPoolCars,
      'deepskyblue',
      viewportLeft,
      viewportRight,
      trackingKeys,
      trackedCar,
    );

    this.#parent.drawHeatmap(viewPoint);

    const floatingMiniMap =
      this.#parent.layoutToolbar.showMiniMap &&
      !this.#parent.layoutToolbar.showVisualizer;
    this.#parent.miniMap.draw(
      floatingMiniMap
        ? {
            viewPoint,
            cars,
            roadColor: '#BBB',
            carColor: 'red',
            backgroundColor: '#2a5',
            mainViewportZoom: this.#parent.viewport.zoom,
          }
        : { viewPoint, cars, mainViewportZoom: this.#parent.viewport.zoom },
    );

    const shownCar = trackedCar;
    this.#parent.drawNetworkVisualizer(
      time,
      shownCar?.brain ?? bestCar.brain,
      shownCar?.sensor?.stateAware,
    );
    const debugCtx = this.#parent.toolbarPanel.showCameraDebug
      ? this.#parent.gameCtx
      : undefined;
    this.#parent.renderCameraView(trackedCar, { debugCtx });
  }
}
