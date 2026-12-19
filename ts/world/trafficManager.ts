import { Point } from '../math/primitives/point.js';
import type { Graph } from '../math/graph/graph.js';
import type { Marking } from './markings/marking.js';
import type { LightState } from './markings/light.js';
import { Light } from './markings/light.js';
import { getNearestPoint } from '../math/utils.js';
import { SIMULATION_FPS } from '../math/worldUnits.js';

// Type definition for the points used internally
type lightControlCenterPoint = Point & {
  lights: Light[];
  ticks: number;
};

/**
 * Simulation steps per light-cycle tick: one tick is one second of simulated
 * time. `GREEN_DURATION` / `YELLOW_DURATION` are counted in these ticks.
 */
const STEPS_PER_LIGHT_TICK = SIMULATION_FPS;
const GREEN_DURATION = 2;
const YELLOW_DURATION = 1;

export class TrafficManager {
  graph: Graph;
  markings: Marking[];
  controlCenters!: lightControlCenterPoint[];
  /** The light clock: simulation steps taken so far. Only `step()` advances it. */
  frameCount: number;

  // Crossroad detection is O(points × segments) and control-center layout only
  // changes when the graph or the set/positions of lights change — never on a
  // plain animation frame. These caches keep `syncControlCenters()` from
  // re-running that scan every frame (was ~76% of frame time on large OSM
  // imports).
  #controlCentersKey: string | null = null;
  #crossroadsCache: Point[] | null = null;
  #crossroadsKey: number | null = null;

  /**
   * @param graphRevision the owner's current graph revision (see
   *   `World.graphRevision`): the key the crossroad cache starts from.
   */
  constructor(graph: Graph, markings: Marking[] = [], graphRevision = 0) {
    // NOTE: the graph is also serialized as part of the world on save, so this
    // reference is redundant on disk (kept for the live control-center logic).
    this.graph = graph;
    this.markings = markings;
    this.frameCount = 0;

    this.#refreshControlCenters(graphRevision);
  }

  // Crossroads, an intersection of two or more roads. Finds graph points where more than 2 segments meet
  #getCrossroads(graphRevision: number): Point[] {
    // Depends only on graph topology; cached per graph revision.
    if (this.#crossroadsCache && this.#crossroadsKey === graphRevision) {
      return this.#crossroadsCache;
    }

    // Count segments incident to each endpoint coordinate in one pass, then
    // pick points with degree > 2. Replaces the old O(points × segments) scan
    // (`seg.includes(point)` → `Point.equals` for every pair) that froze large
    // OSM imports. `Point.equals` is an exact x/y compare, so a "x,y" key
    // matches it exactly.
    const key = (p: Point): string => p.x + ',' + p.y;
    const degree = new Map<string, number>();
    for (const seg of this.graph.segments) {
      const k1 = key(seg.p1);
      const k2 = key(seg.p2);
      degree.set(k1, (degree.get(k1) ?? 0) + 1);
      if (k2 !== k1) degree.set(k2, (degree.get(k2) ?? 0) + 1);
    }

    const subset: Point[] = [];
    for (const point of this.graph.points) {
      if ((degree.get(key(point)) ?? 0) > 2) {
        subset.push(point);
      }
    }

    this.#crossroadsCache = subset;
    this.#crossroadsKey = graphRevision;
    return subset;
  }

  /**
   * Cheap signature of everything that affects control-center layout: the graph
   * topology plus the count and positions of Light markings. When unchanged,
   * the cached control centers are reused instead of rebuilt.
   */
  #controlCentersSignature(graphRevision: number): string {
    let lightHash = 2166136261;
    let lightCount = 0;
    for (const m of this.markings) {
      if (m instanceof Light) {
        lightCount++;
        lightHash ^= (m.center.x * 1000) | 0;
        lightHash = Math.imul(lightHash, 16777619);
        lightHash ^= (m.center.y * 1000) | 0;
        lightHash = Math.imul(lightHash, 16777619);
      }
    }
    return `${graphRevision}|${lightCount}|${lightHash}`;
  }

  /** Rebuilds control centers only when their inputs have changed. */
  #refreshControlCenters(graphRevision: number): void {
    const key = this.#controlCentersSignature(graphRevision);
    if (key === this.#controlCentersKey && this.controlCenters) return;
    this.#initializeControlCenters(graphRevision);
    this.#controlCentersKey = key;
  }

  #initializeControlCenters(graphRevision: number): void {
    this.controlCenters = []; // Reset
    // Filter only Light instances from all markings
    const lights = this.markings.filter((m): m is Light => m instanceof Light);
    if (!lights.length) return; // No lights to manage

    const crossroadPoints = this.#getCrossroads(graphRevision);
    if (crossroadPoints.length === 0) {
      // No intersections to control; nothing to do.
      return;
    }

    for (const light of lights) {
      // Ensure getNearestPoint is available and handles potential null result
      const nearestCrossroadPoint = getNearestPoint(
        light.center,
        crossroadPoints,
      );
      if (!nearestCrossroadPoint) {
        console.warn(
          'Could not find a near intersection for a light at:',
          light.center,
        );
        continue; // Skip this light if no intersection is close enough
      }

      let controlCenter = this.controlCenters.find((c) =>
        c.equals(nearestCrossroadPoint),
      );
      if (!controlCenter) {
        // Create a new point object for the control center to avoid modifying graph points
        controlCenter = new Point(
          nearestCrossroadPoint.x,
          nearestCrossroadPoint.y,
        ) as lightControlCenterPoint;
        controlCenter.lights = [light];
        this.controlCenters.push(controlCenter);
      } else {
        controlCenter.lights.push(light);
      }
    }

    // Calculate ticks per full cycle for each control center
    for (const center of this.controlCenters) {
      center.ticks = center.lights.length * (GREEN_DURATION + YELLOW_DURATION);
    }
  }

  overrideLight(light: Light, state: LightState): void {
    light.override(state);
  }

  releaseOverride(light: Light): void {
    light.releaseOverride();
  }

  releaseAllOverrides(): void {
    for (const light of this.markings) {
      if (light instanceof Light && light.overridden) {
        light.releaseOverride();
      }
    }
  }

  /**
   * Cache maintenance: rebuilds the crossroad / control-center layout when the
   * graph or the set/positions of lights changed, and is a cheap signature
   * compare otherwise. Called from the draw path with the owner's graph
   * revision (`World.graphRevision` — a number that changes when the graph
   * does; no `Graph.hash()` is computed here). Does NOT advance the light
   * clock or touch any light's state — that is `step()`.
   */
  syncControlCenters(graphRevision: number): void {
    this.#refreshControlCenters(graphRevision);
  }

  /**
   * One simulation step: sets every managed light's state for the current
   * `frameCount`, then advances `frameCount` by one. Must be called exactly
   * once per simulation step (from `World.update()`), never from rendering.
   * Uses the control centers as last built by `syncControlCenters()` (or the
   * constructor), so it costs no graph hash.
   */
  step(): void {
    const tick = Math.floor(this.frameCount / STEPS_PER_LIGHT_TICK);

    for (const center of this.controlCenters) {
      // Ensure ticks is defined and non-zero
      if (!center.ticks || !center.lights.length) continue;

      const currentTickInCycle = tick % center.ticks;
      const cycleSegmentDuration = GREEN_DURATION + YELLOW_DURATION;
      // Determine which light should be green/yellow based on the cycle progress
      const greenYellowIndex = Math.floor(
        currentTickInCycle / cycleSegmentDuration,
      );

      // Determine if the active light is in its green or yellow phase
      const stateWithinSegment = currentTickInCycle % cycleSegmentDuration;
      const currentPhase: 'green' | 'yellow' =
        stateWithinSegment < GREEN_DURATION ? 'green' : 'yellow';

      // Update the state of each light controlled by this center
      // Skip lights that have been manually overridden (paused cycling)
      for (let i = 0; i < center.lights.length; i++) {
        if (center.lights[i].overridden) continue;
        if (i === greenYellowIndex) {
          center.lights[i].state = currentPhase;
        } else {
          center.lights[i].state = 'red';
        }
      }
    }

    this.frameCount++;
  }
}
