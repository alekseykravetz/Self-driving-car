import type { Point } from '../../math/primitives/point.js';
import type { Segment } from '../../math/primitives/segment.js';
import type { XY } from '../../math/serialization.js';
import { StaticIndex } from '../../math/staticIndex.js';
import type { RandomSource } from '../../math/utils.js';
import {
  metersToWorldPixels,
  worldPixelsToMeters,
} from '../../math/worldUnits.js';
import type { RoadLink, RoadNetwork } from './roadNetwork.js';
import type { RouteTree } from './routing.js';

/** One car's drive from a house out of the city. */
export interface Trip {
  /** Seconds since midnight at which the driver wants to leave. */
  departAt: number;
  /** Id of the link the house stands on, in the direction the car leaves. */
  link: number;
  /** Metres from the start of that link. */
  position: number;
  /** Index of the exit in the list of route trees. */
  route: number;
}

export interface Demand {
  /** Ordered by departure time. */
  trips: Trip[];
  /** Buildings that send no car: no road close enough. */
  buildingsWithoutRoad: number;
  /** Buildings that send no car: their road leads to no exit. */
  buildingsWithoutRoute: number;
}

export interface DemandOptions {
  /** Ground area (m²) that sends one car. */
  areaPerCar: number;
  /** The file does not tell a shop from a home, so large ones are capped. */
  maxCarsPerBuilding: number;
  /** Seconds since midnight: first departure, busiest moment, last one. */
  windowStart: number;
  windowPeak: number;
  windowEnd: number;
}

export const DEFAULT_DEMAND: Readonly<DemandOptions> = {
  areaPerCar: 380,
  maxCarsPerBuilding: 10,
  windowStart: 8 * 3600,
  windowPeak: 8 * 3600 + 20 * 60,
  windowEnd: 9 * 3600,
};

/** What demand reads of a building (`ts/world/items/building.ts`). */
export interface DemandBuilding {
  center: Point;
  base: { points: readonly XY[] };
}

/** Search radii around a house (m): most stand close to their street. */
const ROAD_SEARCH_METERS = [40, 150];

/** Roads without house exits. */
const NO_HOUSE_ACCESS = /^(motorway|trunk)$|_link$/;

/** One drawn segment of a road that houses can stand on. */
interface Frontage {
  link: RoadLink;
  segment: Segment;
  /** World pixels from the start of the link to the start of the segment. */
  offset: number;
  /** The segment was drawn against the direction of the link. */
  isReversed: boolean;
}

/** Turns buildings into trips to the exit each car reaches first. */
export function createDemand(
  network: RoadNetwork,
  trees: readonly RouteTree[],
  buildings: readonly DemandBuilding[],
  options: DemandOptions,
  rng: RandomSource,
): Demand {
  const frontages = indexFrontages(network);
  const demand: Demand = {
    trips: [],
    buildingsWithoutRoad: 0,
    buildingsWithoutRoute: 0,
  };
  for (const building of buildings) {
    const found = nearestFrontage(frontages, building.center);
    if (!found) {
      demand.buildingsWithoutRoad++;
      continue;
    }
    const start = fastestStart(network, trees, found);
    if (!start) {
      demand.buildingsWithoutRoute++;
      continue;
    }
    const cars = carCount(building, options, rng);
    for (let i = 0; i < cars; i++) {
      demand.trips.push({ departAt: departureTime(options, rng), ...start });
    }
  }
  // The sort is stable, so equal times keep the order of the buildings.
  demand.trips.sort((a, b) => a.departAt - b.departAt);
  return demand;
}

function indexFrontages(network: RoadNetwork): StaticIndex<Frontage> {
  const frontages: Frontage[] = [];
  for (const link of network.links) {
    // One entry per road: `fastestStart` looks at both directions.
    if (link.opposite >= 0 && link.opposite < link.id) continue;
    if (link.roundabout || NO_HOUSE_ACCESS.test(link.roadType ?? '')) continue;
    let offset = 0;
    link.segments.forEach((segment, i) => {
      const isReversed = !segment.p1.equals(link.points[i]);
      frontages.push({ link, segment, offset, isReversed });
      offset += segment.length();
    });
  }
  return new StaticIndex(frontages, ({ segment: { p1, p2 } }, out) => {
    out.minX = Math.min(p1.x, p2.x);
    out.minY = Math.min(p1.y, p2.y);
    out.maxX = Math.max(p1.x, p2.x);
    out.maxY = Math.max(p1.y, p2.y);
  });
}

/** Where a house meets its road, along the drawn direction of the link. */
interface HouseAccess {
  link: RoadLink;
  /** Metres. */
  position: number;
}

function nearestFrontage(
  frontages: StaticIndex<Frontage>,
  house: Point,
): HouseAccess | undefined {
  for (const meters of ROAD_SEARCH_METERS) {
    const radius = metersToWorldPixels(meters);
    let nearest: Frontage | undefined;
    let nearestDistance = radius;
    for (const frontage of frontages.queryNear(house.x, house.y, radius)) {
      const distance = frontage.segment.distanceToPoint(house);
      if (distance < nearestDistance) {
        nearest = frontage;
        nearestDistance = distance;
      }
    }
    if (!nearest) continue;
    const { link, segment, offset, isReversed } = nearest;
    const along = segment.projectPoint(house).offset;
    const share = Math.min(1, Math.max(0, isReversed ? 1 - along : along));
    const position = offset + share * segment.length();
    return { link, position: worldPixelsToMeters(position) };
  }
  return undefined;
}

/** The direction and the exit that take the least time from a house. */
function fastestStart(
  network: RoadNetwork,
  trees: readonly RouteTree[],
  { link, position }: HouseAccess,
): Omit<Trip, 'departAt'> | undefined {
  const length = worldPixelsToMeters(link.length);
  const starts = [{ link, position }];
  if (link.opposite >= 0) {
    starts.push({
      link: network.links[link.opposite],
      position: length - position,
    });
  }
  let best: Omit<Trip, 'departAt'> | undefined;
  let bestSeconds = Infinity;
  for (const start of starts) {
    const saved = (start.position / length) * start.link.travelSeconds;
    trees.forEach((tree, route) => {
      const seconds = tree.secondsToExit[start.link.id] - saved;
      if (seconds < bestSeconds) {
        bestSeconds = seconds;
        best = { link: start.link.id, position: start.position, route };
      }
    });
  }
  return best;
}

/**
 * Cars of one building. The part of a car is drawn by lot, so small houses
 * send their share too: 190 m² at 380 m² per car is a car every second house.
 */
function carCount(
  building: DemandBuilding,
  { areaPerCar, maxCarsPerBuilding }: DemandOptions,
  rng: RandomSource,
): number {
  const cars = Math.min(
    maxCarsPerBuilding,
    groundArea(building.base.points) / areaPerCar,
  );
  return Math.floor(cars) + (rng() < cars % 1 ? 1 : 0);
}

/** Area of a footprint in m². */
function groundArea(points: readonly XY[]): number {
  let doubled = 0;
  points.forEach((point, i) => {
    const next = points[(i + 1) % points.length];
    doubled += point.x * next.y - next.x * point.y;
  });
  return worldPixelsToMeters(worldPixelsToMeters(Math.abs(doubled) / 2));
}

/** Few cars first, most at the peak, then fewer: a triangular distribution. */
function departureTime(
  { windowStart, windowPeak, windowEnd }: DemandOptions,
  rng: RandomSource,
): number {
  const width = windowEnd - windowStart;
  if (width <= 0) return windowStart;
  const rise = windowPeak - windowStart;
  const share = rng();
  return share < rise / width
    ? windowStart + Math.sqrt(share * width * rise)
    : windowEnd - Math.sqrt((1 - share) * width * (width - rise));
}
