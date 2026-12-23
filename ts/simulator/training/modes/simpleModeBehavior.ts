import type { TrainingSimulator } from '../trainingSimulator.js';
import { SimpleWorld } from '../../../world/simple/simpleWorld.js';
import type { Car } from '../../../car/car.js';
import { Point } from '../../../math/primitives/point.js';
import {
  generateInitialTraffic,
  generateTrafficRow,
} from './trafficFactory.js';
import { drawSimulatorCars } from '../simulatorCarDrawPlan.js';
import { scale, type RandomSource } from '../../../math/utils.js';
import { drawCar } from '../../../car/rendering/carRenderer.js';

export const SIMPLE_MODE_CONFIG = {
  initialTrafficY: -700,
  trafficLookahead: 1500,
  trafficRowGap: 200,
  trafficSpeed: 2,
  trafficCullMargin: 600,
  proximityThreshold: 400,
  simpleRoadWidth: 180,
} as const;

const { initialTrafficY: INITIAL_TRAFFIC_Y } = SIMPLE_MODE_CONFIG;

export class SimpleSimState {
  traffic: Car[] = [];
  lastGeneratedTrafficY: number = INITIAL_TRAFFIC_Y;
  simpleViewY: number = 0;
  /** Source of the random traffic rows (default `Math.random`). */
  rng: RandomSource = Math.random;

  reset(startTrafficY: number = INITIAL_TRAFFIC_Y): void {
    this.traffic = [];
    this.lastGeneratedTrafficY = startTrafficY;
  }
}

export function updateSimpleTraffic(
  state: SimpleSimState,
  bestCar: Car,
  simpleWorld: SimpleWorld,
  roadBorders: Point[][],
  startInfo: { x: number; y: number; angle: number },
): void {
  state.lastGeneratedTrafficY -= SIMPLE_MODE_CONFIG.trafficSpeed;

  while (
    state.lastGeneratedTrafficY >
    bestCar.y - SIMPLE_MODE_CONFIG.trafficLookahead
  ) {
    state.lastGeneratedTrafficY -= SIMPLE_MODE_CONFIG.trafficRowGap;
    state.traffic.push(
      ...generateTrafficRow(
        state.lastGeneratedTrafficY,
        (lane) => simpleWorld.getLaneCenter(lane),
        simpleWorld.getLaneCount(),
        startInfo.angle,
        state.rng,
      ),
    );
  }

  const startY = startInfo.y;
  state.traffic = state.traffic.filter(
    (c) => c.y < startY + SIMPLE_MODE_CONFIG.trafficCullMargin,
  );

  for (let i = 0; i < state.traffic.length; i++) {
    state.traffic[i].update(roadBorders);
  }

  state.traffic.sort((a, b) => a.y - b.y);
}

export function updateSimpleCars(
  cars: Car[],
  state: SimpleSimState,
  roadBorders: Point[][],
  idleEnabled: boolean,
  bestCar: Car,
  idleRange: number,
): { aliveCount: number; deadCount: number; frozenCount: number } {
  const PROXIMITY_THRESHOLD = SIMPLE_MODE_CONFIG.proximityThreshold;
  let aliveCount = 0;
  let deadCount = 0;
  let frozenCount = 0;

  for (let i = 0; i < cars.length; i++) {
    const car = cars[i];

    if (car.damaged) {
      deadCount++;
      continue;
    }

    if (
      idleEnabled &&
      car !== bestCar &&
      bestCar.fitness - car.fitness > idleRange
    ) {
      frozenCount++;
      continue;
    }

    const minY = car.y - PROXIMITY_THRESHOLD;
    const maxY = car.y + PROXIMITY_THRESHOLD;

    let lo = 0;
    let hi = state.traffic.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (state.traffic[mid].y < minY) lo = mid + 1;
      else hi = mid;
    }

    const stateAware = car.sensor?.stateAware === true;

    const otherCars: Point[][] = [];
    const nearbyPolygons: Point[][] = [...roadBorders];
    for (
      let j = lo;
      j < state.traffic.length && state.traffic[j].y <= maxY;
      j++
    ) {
      const t = state.traffic[j];
      if (stateAware) {
        otherCars.push(t.polygon);
      } else {
        nearbyPolygons.push(t.polygon);
      }
    }

    car.update(nearbyPolygons, undefined, stateAware ? otherCars : undefined);
    aliveCount++;
  }

  return { aliveCount, deadCount, frozenCount };
}

export class SimpleTrainingStrategy {
  #parent: TrainingSimulator;
  #simpleState: SimpleSimState = new SimpleSimState();

  constructor(parent: TrainingSimulator) {
    this.#parent = parent;
    if (parent.rng) this.#simpleState.rng = parent.rng;
  }

  init(): void {
    this.#parent.toolbarPanel.hideGroups('world', 'borders', 'borders-sep');
    this.#parent.toolbarPanel.configureSelectors({ carMode: 'multi' });
    this.#parent.toolbarPanel.hideSelectedWorldRow();
    this.#parent.toolbarPanel.hideCameraDebug();
    this.#parent.showHeatmapLayerOnly();
    this.#parent.layoutToolbar.setDefaultLayoutMode('camera-big');
    this.#parent.mapStrip = true;

    const simpleWorld = new SimpleWorld(
      this.#parent.gameCanvas.width / 2,
      SIMPLE_MODE_CONFIG.simpleRoadWidth,
    );
    this.#parent.world = simpleWorld;

    const startInfo = this.#parent.getStartInfo();
    this.#parent.openWorldView({
      graph: simpleWorld.graph,
      zoom: 1,
      offset: new Point(-simpleWorld.getCenter(), -100),
      viewportMode: this.#parent.toolbarPanel.viewportMode,
      cameraStart: startInfo,
    });

    this.#parent.startSession({
      evaluateFitness: (car: Car) => startInfo.y - car.y,
      onCarsCreated: () => {
        this.#simpleState.traffic = generateInitialTraffic(
          (lane) => (this.#parent.world as SimpleWorld).getLaneCenter(lane),
          startInfo.angle,
        );
        this.#simpleState.lastGeneratedTrafficY = -700;
        this.#parent.updateRoadBorders();
        this.#parent.snapCameraToStart();
        this.#parent.setPaused(false);
        this.#parent.resetHeatmap();
      },
    });

    this.#simpleState.traffic = generateInitialTraffic(
      (lane) => simpleWorld.getLaneCenter(lane),
      startInfo.angle,
    );

    this.#parent.updateRoadBorders();
    this.#parent.openInitModal('entry');
  }

  update(): void {
    const cars = this.#parent.session.cars;
    const { bestCar, trackTarget } = this.#parent.resolveTrackTarget();

    if (
      !cars.length ||
      !this.#parent.world ||
      !this.#parent.viewport ||
      !this.#parent.roadBorders ||
      !bestCar
    ) {
      return;
    }

    const simpleWorld = this.#parent.world as SimpleWorld;

    updateSimpleTraffic(
      this.#simpleState,
      bestCar,
      simpleWorld,
      this.#parent.roadBorders,
      this.#parent.getStartInfo(),
    );

    const { idleRange } = this.#parent.session.settings;
    const { aliveCount, deadCount, frozenCount } = updateSimpleCars(
      cars,
      this.#simpleState,
      this.#parent.roadBorders,
      this.#parent.session.idleEnabled,
      bestCar,
      idleRange,
    );

    const startInfo = this.#parent.getStartInfo();
    const currentDist = Math.round(startInfo.y - bestCar.y);
    this.#parent.updateTrainingMetrics(
      currentDist,
      aliveCount,
      deadCount,
      frozenCount,
    );

    this.#parent.recordHeatmap(cars);
    this.#parent.recordHeatmap(this.#simpleState.traffic);

    if (trackTarget) {
      this.#parent.viewport.offset.x = -simpleWorld.getCenter();
      this.#parent.viewport.offset.y = -trackTarget.y;
    }
    const totalOffset = this.#parent.viewport.getOffset();
    this.#simpleState.simpleViewY = -totalOffset.y;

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
    if (this.#parent.mapShown) {
      this.#drawMap(trackedCar, trackingKeys);
    }

    const shownCar = trackedCar;
    this.#parent.drawNetworkVisualizer(
      time,
      shownCar?.brain ?? bestCar.brain,
      shownCar?.sensor?.stateAware,
    );

    if (this.#parent.miniMap) {
      const viewPoint = scale(this.#parent.viewport.getOffset(), -1);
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
    }

    this.#parent.renderCameraView(trackedCar, {
      traffic: this.#simpleState.traffic,
    });
  }

  /** The road, the traffic, the cars and the heatmap on the map canvas. */
  #drawMap(trackedCar: Car, trackingKeys: boolean): void {
    const { viewport } = this.#parent;
    if (!viewport) return;
    const simpleWorld = this.#parent.world as SimpleWorld;
    const cars = this.#parent.session.cars;
    const viewportTop =
      this.#simpleState.simpleViewY -
      this.#parent.gameCanvas.height * 0.5 * viewport.zoom;
    const viewportBottom =
      this.#simpleState.simpleViewY +
      this.#parent.gameCanvas.height * 0.5 * viewport.zoom;

    const settings = this.#parent.session.settings;
    const drawMasks = settings.carCount <= 5000;

    simpleWorld.draw(this.#parent.gameCtx, { viewPoint: new Point(0, 0) });
    this.#parent.drawScale();

    for (let i = 0; i < this.#simpleState.traffic.length; i++) {
      if (
        this.#simpleState.traffic[i].y > viewportTop - 100 &&
        this.#simpleState.traffic[i].y < viewportBottom + 100
      ) {
        drawCar(
          this.#parent.gameCtx,
          this.#simpleState.traffic[i].toDrawData(),
          {},
        );
      }
    }

    drawSimulatorCars(
      this.#parent.gameCtx,
      cars,
      this.#parent.session.bestPool,
      viewportTop - 100,
      viewportBottom + 100,
      drawMasks,
      'gold',
      this.#parent.session.prevPoolCars,
      'deepskyblue',
      -Infinity,
      Infinity,
      trackingKeys,
      trackedCar,
    );

    this.#parent.drawHeatmap(viewport.getVisibleBounds());
  }
}
