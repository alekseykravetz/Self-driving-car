import type { Graph } from '../../math/graph/graph.js';
import { HeatmapGrid } from '../../math/heatmapGrid.js';
import type { XY } from '../../math/serialization.js';
import type { RandomSource } from '../../math/utils.js';
import { CarPlacement } from './carPlacement.js';
import { createDemand, DEFAULT_DEMAND } from './demand.js';
import type { Demand, DemandBuilding, PeakShape } from './demand.js';
import { CarState, FlowEngine, TICK_SECONDS } from './flowEngine.js';
import { FlowMetrics, SAMPLE_SECONDS } from './flowMetrics.js';
import { compileRoadNetwork } from '../../world/traffic/roadNetwork.js';
import type { RoadNetwork } from '../../world/traffic/roadNetwork.js';
import { roadNameOf } from './roadNames.js';
import { RoadPicker } from './roadPicker.js';
import { buildRouteTrees, findCityExits } from './routing.js';
import type { CityExit, RouteTree } from './routing.js';
import type { SignalColor } from '../../world/traffic/signalPlan.js';
import { compileTrafficControl } from './trafficControl.js';
import type { RoadSign, TrafficControl } from './trafficControl.js';
import { findWorstPlaces } from './worstPlaces.js';
import type { JamPlace } from './worstPlaces.js';

/** What the user chooses before a rush hour starts. */
export interface RushHourSettings {
  /** Square metres of building that send one car. */
  areaPerCar: number;
  /** Seconds since midnight: when the first and the last car leave. */
  windowStart: number;
  windowEnd: number;
  /** When most cars leave, and how close to that moment. */
  windowPeak: number;
  peakShape: PeakShape;
  /** A weight per city exit; `null` = each car takes the nearest one. */
  exitShares: readonly number[] | null;
  /** Roads that nobody may turn into, as `RushHourRun.roadAt` names them. */
  closedRoads: readonly number[];
}

export const DEFAULT_RUSH_HOUR: Readonly<RushHourSettings> = {
  areaPerCar: DEFAULT_DEMAND.areaPerCar,
  windowStart: DEFAULT_DEMAND.windowStart,
  windowEnd: DEFAULT_DEMAND.windowEnd,
  windowPeak: DEFAULT_DEMAND.windowPeak,
  peakShape: DEFAULT_DEMAND.peakShape,
  exitShares: null,
  closedRoads: [],
};

const STEPS_PER_SAMPLE = Math.round(SAMPLE_SECONDS / TICK_SECONDS);
/** The map of lost time needs the place of every car, so it is fed less. */
const SAMPLES_PER_MAP = 5;
const EVERYWHERE = {
  minX: -Infinity,
  minY: -Infinity,
  maxX: Infinity,
  maxY: Infinity,
};

/** Why a world cannot have a rush hour. */
export type RushHourProblem = 'no-roads' | 'no-exits' | 'no-cars';

export interface RushHourCounts {
  /** Model time, in seconds since midnight. */
  time: number;
  /** All cars of the run. */
  total: number;
  /** Wants to leave, but the street in front of the house is full. */
  waiting: number;
  driving: number;
  arrived: number;
  /** Cars that the junction rules had locked in: more than a few mean that
   * the rules are wrong, not that the city is full. */
  freed: number;
}

/** A way out of the city. */
export interface ExitPlan {
  point: XY;
  /** The road that leads out there. */
  name: string | undefined;
  /** Cars of this run that leave there. */
  cars: number;
}

/** What is left of a run when the next one starts: enough to compare them. */
export interface RunRecord {
  settings: RushHourSettings;
  /** All cars of the run. */
  cars: number;
  metrics: FlowMetrics;
}

/** What the run reads of a world. */
export interface RushHourWorld {
  graph: Graph;
  buildings: readonly DemandBuilding[];
  /** Traffic lights and signs; the other markings are passed over. */
  markings?: readonly (RoadSign & { type: string })[];
}

/**
 * One rush hour of a world, from the first car that leaves its house to the
 * last one that leaves the city. The same settings give the same run.
 */
export class RushHourRun {
  readonly network: RoadNetwork;
  #exits: CityExit[];
  #trees!: RouteTree[];
  #picker: RoadPicker | undefined;
  #control: TrafficControl;
  #buildings: readonly DemandBuilding[];
  #createRandom: () => RandomSource;
  #demand!: Demand;
  #engine!: FlowEngine;
  #settings!: RushHourSettings;
  #metrics!: FlowMetrics;
  #lostTime!: HeatmapGrid;
  #placement: CarPlacement;
  #stepsToSample = 0;
  #samplesToMap = 0;

  /** @param createRandom - A fresh source for every restart. */
  constructor(
    world: RushHourWorld,
    settings: RushHourSettings,
    createRandom: () => RandomSource,
  ) {
    this.network = compileRoadNetwork(world.graph);
    this.#exits = findCityExits(this.network);
    const signs = (...types: string[]): RoadSign[] =>
      (world.markings ?? []).filter(({ type }) => types.includes(type));
    this.#control = compileTrafficControl(this.network, {
      lights: signs('light'),
      givesWay: signs('yield', 'stop'),
    });
    this.#buildings = world.buildings;
    this.#placement = new CarPlacement(this.network);
    this.#createRandom = createRandom;
    this.restart(settings);
  }

  /** Puts every car back into its house. */
  restart(settings: RushHourSettings): void {
    const { closedRoads, ...demandOptions } = settings;
    const closed = new Set(closedRoads.flatMap((id) => this.#bothWays(id)));
    this.#trees = buildRouteTrees(this.network, this.#exits, closed);
    this.#demand = createDemand(
      this.network,
      this.#trees,
      this.#buildings,
      { ...DEFAULT_DEMAND, ...demandOptions },
      this.#createRandom(),
    );
    this.#settings = settings;
    this.#engine = new FlowEngine(
      this.network,
      this.#trees,
      this.#demand.trips,
      settings.windowStart,
      this.#control,
    );
    this.#metrics = new FlowMetrics(this.network, this.#control);
    this.#lostTime = new HeatmapGrid();
    this.#stepsToSample = 0;
    this.#samplesToMap = 0;
    this.#metrics.sample(this.#engine);
  }

  #bothWays(link: number): number[] {
    const { opposite } = this.network.links[link];
    return opposite < 0 ? [link] : [link, opposite];
  }

  /**
   * The road under a point of the map: the id of one of its links.
   * @param reach - World pixels.
   */
  roadAt(point: XY, reach: number): number | undefined {
    this.#picker ??= new RoadPicker(this.network);
    return this.#picker.roadAt(point, reach);
  }

  /** The city exits, in the order of `RushHourSettings.exitShares`. */
  exitPlans(): ExitPlan[] {
    const cars = this.#exits.map(() => 0);
    for (const { route } of this.#demand.trips) cars[route]++;
    return this.#exits.map(({ node, link }, i) => ({
      point: this.network.nodes[node].point,
      name: roadNameOf(this.network.links[link]),
      cars: cars[i],
    }));
  }

  /** This run, to be compared with a later one. It goes on with the run. */
  get record(): RunRecord {
    return {
      settings: this.#settings,
      cars: this.#demand.trips.length,
      metrics: this.#metrics,
    };
  }

  /** Where the cars of this run are drawn. */
  get placement(): CarPlacement {
    return this.#placement;
  }

  /** How much time was lost so far, and on which roads. */
  get metrics(): FlowMetrics {
    return this.#metrics;
  }

  /** How much time was lost so far, on a grid over the map. */
  get lostTime(): HeatmapGrid {
    return this.#lostTime;
  }

  /** The places that cost the most time so far, worst first. */
  worstPlaces(count: number): JamPlace[] {
    return findWorstPlaces(this.network, this.#metrics, this.#control, count);
  }

  get engine(): FlowEngine {
    return this.#engine;
  }

  /** How many ways out the city has. */
  get exits(): number {
    return this.#exits.length;
  }

  get problem(): RushHourProblem | null {
    if (this.network.links.length === 0) return 'no-roads';
    if (this.#exits.length === 0) return 'no-exits';
    if (this.#demand.trips.length === 0) return 'no-cars';
    return null;
  }

  /** Buildings that send no car: no road close by, or none leads out. */
  get buildingsLeftOut(): number {
    const { buildingsWithoutRoad, buildingsWithoutRoute } = this.#demand;
    return buildingsWithoutRoad + buildingsWithoutRoute;
  }

  get hasStarted(): boolean {
    return this.#engine.time > this.#settings.windowStart;
  }

  get isFinished(): boolean {
    const { total, arrived } = this.counts();
    return total > 0 && arrived === total;
  }

  /** What the lights of the world show, in the order of its markings. */
  lightColors(): SignalColor[] {
    return this.#control.signals.linkOfLight.map((_, index) =>
      this.#engine.colorOfLight(index),
    );
  }

  counts(): RushHourCounts {
    const states = this.#engine.countStates();
    return {
      time: this.#engine.time,
      total: this.#engine.trips.length,
      waiting: states[CarState.Waiting],
      driving: states[CarState.Driving],
      arrived: states[CarState.Arrived],
      freed: this.#engine.freedCars,
    };
  }

  /** @param seconds - Model time to let pass. */
  advance(seconds: number): void {
    this.#engine.advance(seconds, () => this.#watch());
    // Nobody is left to lose time: this only notes when the last one left.
    if (this.isFinished) this.#metrics.sample(this.#engine);
  }

  #watch(): void {
    if (++this.#stepsToSample < STEPS_PER_SAMPLE) return;
    this.#stepsToSample = 0;
    this.#metrics.sample(this.#engine);
    if (++this.#samplesToMap < SAMPLES_PER_MAP) return;
    this.#samplesToMap = 0;
    this.#lostTime.record(
      this.#placement
        .carsIn(this.#engine, EVERYWHERE)
        .map(({ x, y, lost }) => ({ x, y, lost, speed: 0, damaged: false })),
    );
  }
}
