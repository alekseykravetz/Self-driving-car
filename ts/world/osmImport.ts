import type { Osm } from '../math/osm-importer/osm.js';
import type { Point } from '../math/primitives/point.js';
import { Polygon } from '../math/primitives/polygon.js';
import type { Segment } from '../math/primitives/segment.js';
import { Building } from './items/building.js';
import { Crossing } from './markings/crossing.js';
import { Light } from './markings/light.js';
import { Stop } from './markings/stop.js';
import { Yield } from './markings/yield.js';
import {
  expandDirectionalMarking,
  OSM_STOP_YIELD_SIZE_PX,
} from './osmDirectionalMarkings.js';
import type { World } from './world.js';

type ParsedOsm = ReturnType<typeof Osm.parseRoads>;

/** Markings placed between two yields: few enough not to freeze a tab. */
const MARKINGS_PER_SLICE = 16;

const keyOf = (p: Point): string => `${p.x},${p.y}`;

/**
 * Puts parsed OpenStreetMap data into a world, in place of its roads, markings
 * and buildings. The geometry is not generated yet: call
 * `world.generateAsync()` afterwards. The world editor and
 * `scripts/import-city.mjs` share this, so both make the same world.
 *
 * Yields the share of markings placed, from 0 to 1.
 */
export function* applyOsmGen(
  world: World,
  { points, segments, lights, crossings, stops, yields, buildings }: ParsedOsm,
): Generator<number, void> {
  world.graph.points = points;
  world.graph.segments = segments;

  // In place: the world's TrafficLights holds this exact array.
  world.markings.length = 0;
  const total = lights.length + crossings.length + stops.length + yields.length;
  let done = 0;
  const add = (marking: Light | Crossing | Stop | Yield): void => {
    // Anchored to the graph, so it follows later road edits.
    marking.setAnchor(world.graph);
    world.markings.push(marking);
  };
  const shouldYield = (): boolean => ++done % MARKINGS_PER_SLICE === 0;

  for (const { center, directionVector, width } of lights) {
    add(new Light(center, directionVector, width));
    if (shouldYield()) yield done / total;
  }
  for (const { center, directionVector, width, height } of crossings) {
    add(new Crossing(center, directionVector, width, height ?? width));
    if (shouldYield()) yield done / total;
  }
  // Indexed once: a scan of all segments per sign would be quadratic.
  const incident = indexByEndpoint(segments);
  for (const [Sign, seeds] of [
    [Stop, stops],
    [Yield, yields],
  ] as const) {
    for (const seed of seeds) {
      for (const lane of expandDirectionalMarking(
        seed.center,
        seed.directionVector,
        world.graph,
        undefined,
        incident.get(keyOf(seed.center)) ?? [],
      )) {
        add(
          new Sign(
            lane.center,
            lane.directionVector,
            OSM_STOP_YIELD_SIZE_PX,
            OSM_STOP_YIELD_SIZE_PX,
          ),
        );
      }
      if (shouldYield()) yield done / total;
    }
  }

  // Real footprints flag the world as OSM-sourced, so that generation never
  // overwrites them; without any, the procedural generator fills the streets.
  world.buildings = buildings.map(
    ({ points: ring, height, houseNumber }) =>
      new Building(new Polygon(ring), height, houseNumber),
  );
  world.buildingSource = buildings.length > 0 ? 'osm' : 'generated';
}

function indexByEndpoint(segments: readonly Segment[]): Map<string, Segment[]> {
  const index = new Map<string, Segment[]>();
  for (const segment of segments) {
    for (const key of new Set([keyOf(segment.p1), keyOf(segment.p2)])) {
      const list = index.get(key);
      if (list) list.push(segment);
      else index.set(key, [segment]);
    }
  }
  return index;
}
