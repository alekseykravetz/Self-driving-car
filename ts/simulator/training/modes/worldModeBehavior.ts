import type { TrainingSimulator } from '../trainingSimulator.js';
import { SpatialHashGrid } from '../../../math/spatialGrid.js';
import type { GridSegment } from '../../../math/spatialGrid.js';
import { TrafficControlGrid } from '../../../math/trafficControlGrid.js';
import type { BorderMode } from '../../../simulation/types.js';
import type { Car } from '../../../car/car.js';
import type { SensorTrafficControl } from '../../../car/sensors/sensor.js';
import type { Segment } from '../../../math/primitives/segment.js';
import type { Point } from '../../../math/primitives/point.js';
import type { World } from '../../../world/world.js';
import { StoreManager } from '../../../store/storeManager.js';
import { loadWorldOrEmpty } from '../../../world/loader/loadWorld.js';
import { queryBordersNearCar } from '../../../simulation/spatialGridUtils.js';
import {
  buildTrafficControls,
  queryTrafficControlsNearCar,
} from '../../../simulation/trafficControlUtils.js';
import { handleCollisionWithRoadBorders } from './borderCollision.js';
import { carCullBounds, drawSimulatorCars } from '../simulatorCarDrawPlan.js';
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

  constructor(parent: TrainingSimulator) {
    this.#parent = parent;
  }

  init(_worldInfo: World | null): void {
    this.#parent.toolbarPanel.configureSelectors({
      carMode: 'multi',
      onWorldSelected: (entry) =>
        this.#parent.switchWorld((entry?.data as World) ?? null, (world) =>
          this.initializeSimulator(world),
        ),
    });

    this.#parent.startSession({
      evaluateFitness: (car: Car) => car.fitness,
      onCarsCreated: () => {
        this.#parent.updateRoadBorders();
        this.#rebuildGrid();
        this.#parent.snapCameraToStart();
        this.#parent.setPaused(false);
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

    this.#parent.openWorldView({
      graph: this.#parent.world.graph,
      zoom: this.#parent.world.zoom,
      offset: this.#parent.world.offset,
      viewportMode: this.#parent.toolbarPanel.viewportMode,
      cameraStart: this.#parent.getStartInfo(),
    });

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

    const cars = this.#parent.session.cars;
    const bestCar = this.#parent.session.bestCar;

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
    const { idleRange } = this.#parent.session.settings;
    const { aliveCount, deadCount, frozenCount } = updateWorldCars(
      cars,
      this.#borderGrid,
      this.#trafficGrid,
      this.#parent.toolbarPanel.borderMode,
      collisionBorders,
      bestCar,
      this.#parent.session.idleEnabled,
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

    const currentBestCar = this.#parent.session.bestCar || bestCar;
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
    const cars = this.#parent.session.cars;
    const bestCar = this.#parent.session.bestCar;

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

    const trackingKeys = this.#parent.toolbarPanel.trackingMode === 'keys';
    const keysCar = trackingKeys
      ? cars.find((c) => c.type === 'KEYS')
      : undefined;
    const trackedCar = keysCar ?? this.#parent.getBestTrackingCar(bestCar);

    this.#parent.viewport.reset();
    const viewPoint = scale(this.#parent.viewport.getOffset(), -1);
    if (this.#parent.mapShown) {
      this.#drawMap(viewPoint, trackedCar, trackingKeys);
    }

    this.#parent.miniMap.draw(
      this.#parent.miniMapGreenPalette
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

  /** The world, the cars and the heatmap on the map canvas. */
  #drawMap(viewPoint: Point, trackedCar: Car, trackingKeys: boolean): void {
    const { world, viewport } = this.#parent;
    if (!world || !viewport) return;
    const cars = this.#parent.session.cars;
    // The one visible rectangle of this frame: the world, the cars and the
    // heatmap are all culled by it.
    const visible = viewport.getVisibleBounds();

    world.draw(this.#parent.gameCtx, {
      viewPoint,
      showStartMarkings: false,
      layers: this.#parent.worldLayers,
      screenBounds: visible,
      renderRadius: viewport.getRenderRadius(),
    });
    this.#parent.drawScale();

    // Cull cars by what is on screen (plus a margin for a car straddling the
    // edge). The rectangle follows the zoom: zoomed out, every visible car is
    // drawn; zoomed in, cars far off screen are not converted at all.
    const {
      top: viewportTop,
      bottom: viewportBottom,
      left: viewportLeft,
      right: viewportRight,
    } = carCullBounds(visible);
    const settings = this.#parent.session.settings;
    const drawMasks = settings.carCount <= 5000;

    drawSimulatorCars(
      this.#parent.gameCtx,
      cars,
      this.#parent.session.bestPool,
      viewportTop,
      viewportBottom,
      drawMasks,
      'gold',
      this.#parent.session.prevPoolCars,
      'deepskyblue',
      viewportLeft,
      viewportRight,
      trackingKeys,
      trackedCar,
    );

    this.#parent.drawHeatmap(visible);
  }
}
