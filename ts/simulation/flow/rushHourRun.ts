import type { Graph } from '../../math/graph/graph.js';
import { HeatmapGrid } from '../../math/heatmapGrid.js';
import type { RandomSource } from '../../math/utils.js';
import { CarPlacement } from './carPlacement.js';
import { createDemand, DEFAULT_DEMAND } from './demand.js';
import type { Demand, DemandBuilding } from './demand.js';
import { CarState, FlowEngine, TICK_SECONDS } from './flowEngine.js';
import { FlowMetrics, SAMPLE_SECONDS } from './flowMetrics.js';
import { compileRoadNetwork } from './roadNetwork.js';
import type { RoadNetwork } from './roadNetwork.js';
import { buildRouteTrees, findCityExits } from './routing.js';
import type { RouteTree } from './routing.js';
import type { SignalColor } from './signalPlan.js';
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
}

export const DEFAULT_RUSH_HOUR: Readonly<RushHourSettings> = {
  areaPerCar: DEFAULT_DEMAND.areaPerCar,
  windowStart: DEFAULT_DEMAND.windowStart,
  windowEnd: DEFAULT_DEMAND.windowEnd,
};

/** The busiest moment comes after a third of the window (8:20 of 8 to 9). */
const PEAK_SHARE = 1 / 3;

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
  readonly exits: number;
  #trees: RouteTree[];
  #control: TrafficControl;
  #buildings: readonly DemandBuilding[];
  #createRandom: () => RandomSource;
  #demand!: Demand;
  #engine!: FlowEngine;
  #startTime = 0;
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
    const exits = findCityExits(this.network);
    this.exits = exits.length;
    this.#trees = buildRouteTrees(this.network, exits);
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
    const { areaPerCar, windowStart, windowEnd } = settings;
    this.#demand = createDemand(
      this.network,
      this.#trees,
      this.#buildings,
      {
        ...DEFAULT_DEMAND,
        areaPerCar,
        windowStart,
        windowPeak: windowStart + (windowEnd - windowStart) * PEAK_SHARE,
        windowEnd,
      },
      this.#createRandom(),
    );
    this.#startTime = windowStart;
    this.#engine = new FlowEngine(
      this.network,
      this.#trees,
      this.#demand.trips,
      windowStart,
      this.#control,
    );
    this.#metrics = new FlowMetrics(this.network, this.#control);
    this.#lostTime = new HeatmapGrid();
    this.#stepsToSample = 0;
    this.#samplesToMap = 0;
    this.#metrics.sample(this.#engine);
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

  get problem(): RushHourProblem | null {
    if (this.network.links.length === 0) return 'no-roads';
    if (this.exits === 0) return 'no-exits';
    if (this.#demand.trips.length === 0) return 'no-cars';
    return null;
  }

  /** Buildings that send no car: no road close by, or none leads out. */
  get buildingsLeftOut(): number {
    const { buildingsWithoutRoad, buildingsWithoutRoute } = this.#demand;
    return buildingsWithoutRoad + buildingsWithoutRoute;
  }

  get hasStarted(): boolean {
    return this.#engine.time > this.#startTime;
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
