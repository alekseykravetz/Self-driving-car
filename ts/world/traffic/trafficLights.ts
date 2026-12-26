import type { Graph } from '../../math/graph/graph.js';
import { SIMULATION_FPS } from '../../math/worldUnits.js';
import { Light, type LightState } from '../markings/light.js';
import type { Marking } from '../markings/marking.js';
import { compileRoadNetwork } from './roadNetwork.js';
import { compileSignals, Signals } from './signalPlan.js';
import type { SignalLayout } from './signalPlan.js';

/**
 * The traffic lights of a world: finds the road and the junction of every
 * `Light` marking and switches them. The rules are those of the Rush Hour
 * lights (`signalPlan.ts`); no page tells the world where its cars wait, so
 * every direction gets the same time.
 */
export class TrafficLights {
  #graph: Graph;
  /** The world's own array, shared by reference. */
  #markings: readonly Marking[];
  #lights: Light[] = [];
  #signals = new Signals(NO_LIGHTS);
  /** What the signals were compiled from. */
  #compiledFrom = '';
  #steps = 0;

  /** @param graphRevision - The owner's `World.graphRevision`. */
  constructor(graph: Graph, markings: readonly Marking[], graphRevision = 0) {
    this.#graph = graph;
    this.#markings = markings;
    this.sync(graphRevision);
  }

  /** Simulation steps taken so far. */
  get steps(): number {
    return this.#steps;
  }

  /** Which road each light stops, and which lights belong together. */
  get layout(): SignalLayout {
    return this.#signals.layout;
  }

  /**
   * Finds the roads and junctions again when the graph or a light changed, and
   * is cheap otherwise. Never changes what a light shows: that is `step()`.
   */
  sync(graphRevision: number): void {
    const lights = this.#markings.filter((m): m is Light => m instanceof Light);
    const source = `${graphRevision}|${lights
      .map(({ center: c, directionVector: d }) => [c.x, c.y, d.x, d.y].join())
      .join(' ')}`;
    if (source === this.#compiledFrom) return;
    this.#compiledFrom = source;
    this.#lights = lights;
    this.#signals = new Signals(
      lights.length > 0
        ? compileSignals(compileRoadNetwork(this.#graph), lights)
        : NO_LIGHTS,
    );
  }

  /**
   * One simulation step. Called once per step from `World.update()`, never from
   * a draw. A light set by hand keeps its state while the others go on.
   */
  step(): void {
    this.#signals.step(1 / SIMULATION_FPS);
    this.#lights.forEach((light, index) => {
      if (!light.overridden) light.state = this.#signals.colorOfLight(index);
    });
    this.#steps++;
  }

  /** Sets every light by hand, until `releaseAll()`. */
  overrideAll(state: LightState): void {
    for (const light of this.#lights) light.override(state);
  }

  /** Gives every light that was set by hand back to its junction. */
  releaseAll(): void {
    for (const light of this.#lights) light.releaseOverride();
  }
}

const NO_LIGHTS: SignalLayout = {
  stopAt: new Float64Array(0),
  linkOfLight: [],
  junctions: [],
};
