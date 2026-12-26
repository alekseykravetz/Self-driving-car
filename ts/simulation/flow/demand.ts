import type { Point } from '../../math/primitives/point.js';
import type { Segment } from '../../math/primitives/segment.js';
import type { XY } from '../../math/serialization.js';
import { StaticIndex } from '../../math/staticIndex.js';
import type { RandomSource } from '../../math/utils.js';
import {
  metersToWorldPixels,
  worldPixelsToMeters,
} from '../../math/worldUnits.js';
import type { RoadLink, RoadNetwork } from '../../world/traffic/roadNetwork.js';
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
  peakShape: PeakShape;
  /**
   * How the cars are shared out between the exits, one weight per route tree;
   * `null` = each car takes the exit it reaches first. The weights need not add
   * up to anything; if all are 0 they count as `null`.
   */
  exitShares: readonly number[] | null;
}

/** How the departures crowd around the busiest moment. */
export type PeakShape = 'even' | 'normal' | 'sharp';

export const DEFAULT_DEMAND: Readonly<DemandOptions> = {
  areaPerCar: 380,
  maxCarsPerBuilding: 10,
  // Traffic counts of the Ministry of Transport: the junctions of Israel are
  // busiest from 7:30 to 8:30, the ways out of Ashkelon from 6:45 to 7:45.
  windowStart: 7 * 3600,
  windowPeak: 7 * 3600 + 20 * 60,
  windowEnd: 8 * 3600,
  peakShape: 'normal',
  exitShares: null,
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

/** Where a car starts, by which exit it leaves, and how long that takes. */
interface Start extends Omit<Trip, 'departAt'> {
  seconds: number;
}

/**
 * Turns buildings into trips. The same random source gives the same cars at
 * the same times whatever the roads and the exits are, so that two runs differ
 * only by what was changed between them.
 */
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
  const shares = options.exitShares?.some((share) => share > 0)
    ? options.exitShares
    : null;
  const drivers: { departAt: number; starts: Start[] }[] = [];
  for (const building of buildings) {
    const found = nearestFrontage(frontages, building.center);
    if (!found) {
      demand.buildingsWithoutRoad++;
      continue;
    }
    const starts = startsFrom(network, trees, found).filter(
      ({ route }) => !shares || shares[route] > 0,
    );
    if (starts.length === 0) demand.buildingsWithoutRoute++;
    const cars = carCount(building, options, rng);
    for (let i = 0; i < cars; i++) {
      drivers.push({ departAt: departureTime(options, rng), starts });
    }
  }
  const detours =
    shares &&
    balanceExits(
      drivers.map(({ starts }) => starts),
      shares,
    );
  // Those who cannot leave were drawn too, and draw a lot too: so a closed
  // road changes no other car.
  for (const { departAt, starts } of drivers) {
    const lot = detours ? rng() : 0;
    if (starts.length === 0) continue;
    const { link, position, route } = detours
      ? drawStart(starts, detours, lot)
      : fastest(starts);
    demand.trips.push({ departAt, link, position, route });
  }
  // The sort is stable, so equal times keep the order of the buildings.
  demand.trips.sort((a, b) => a.departAt - b.departAt);
  return demand;
}

const fastest = (starts: readonly Start[]): Start =>
  starts.reduce((best, start) => (start.seconds < best.seconds ? start : best));

/** Exits that differ by less than this (s) are nearly the same to a driver. */
const INDIFFERENCE = 5;
/** The search for the balance begins as if drivers cared this little (s). */
const FIRST_INDIFFERENCE = 600;
const BALANCE_ROUNDS = 80;

/**
 * How likely a driver is to take each start: the faster the likelier.
 * @param detours - Per route: seconds that count on top of the drive.
 */
function chances(
  starts: readonly Start[],
  detours: readonly number[],
  indifference: number,
): number[] {
  const costs = starts.map(({ seconds, route }) => seconds + detours[route]);
  const least = Math.min(...costs);
  const weights = costs.map((cost) => Math.exp((least - cost) / indifference));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight) => weight / total);
}

/** @param lot - From 0 to 1. */
function drawStart(
  starts: readonly Start[],
  detours: readonly number[],
  lot: number,
): Start {
  let left = lot;
  const index = chances(starts, detours, INDIFFERENCE).findIndex(
    (chance) => (left -= chance) < 0,
  );
  return starts.at(index)!;
}

/**
 * Shares the cars out between the exits so that they drive little further than
 * the shares demand: a draw without regard to distance would send half the city
 * against the other half. It finds the seconds that each exit must count extra
 * until the drivers choose them in the right numbers (Sinkhorn's algorithm).
 */
function balanceExits(
  drivers: readonly (readonly Start[])[],
  shares: readonly number[],
): number[] {
  const total = shares.reduce((sum, share) => sum + share, 0);
  const leaving = drivers.filter((starts) => starts.length > 0);
  const detours = shares.map(() => 0);
  for (let round = 0; round < BALANCE_ROUNDS; round++) {
    const cooling = Math.min(1, (2 * round) / BALANCE_ROUNDS);
    const indifference =
      FIRST_INDIFFERENCE * (INDIFFERENCE / FIRST_INDIFFERENCE) ** cooling;
    const cars = shares.map(() => 0);
    for (const starts of leaving) {
      chances(starts, detours, indifference).forEach(
        (chance, i) => (cars[starts[i].route] += chance),
      );
    }
    cars.forEach((count, route) => {
      const wanted = (shares[route] / total) * leaving.length;
      if (count > 0 && wanted > 0) {
        detours[route] += indifference * Math.log(count / wanted);
      }
    });
  }
  return detours;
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

/** Per exit that a house can reach: the direction that takes the least time. */
function startsFrom(
  network: RoadNetwork,
  trees: readonly RouteTree[],
  { link, position }: HouseAccess,
): Start[] {
  const length = worldPixelsToMeters(link.length);
  const sides = [{ link, position }];
  if (link.opposite >= 0) {
    sides.push({
      link: network.links[link.opposite],
      position: length - position,
    });
  }
  const starts: Start[] = [];
  trees.forEach((tree, route) => {
    const perSide = sides.map((side) => ({
      link: side.link.id,
      position: side.position,
      route,
      seconds:
        tree.secondsToExit[side.link.id] -
        (side.position / length) * side.link.travelSeconds,
    }));
    const start = fastest(perSide);
    if (start.seconds < Infinity) starts.push(start);
  });
  return starts;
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

/**
 * Few cars first, most at the peak, then fewer: a triangular distribution. A
 * sharp peak has them closer to the busiest moment, an even one ignores it.
 */
function departureTime(
  { windowStart, windowPeak, windowEnd, peakShape }: DemandOptions,
  rng: RandomSource,
): number {
  const width = windowEnd - windowStart;
  if (width <= 0) return windowStart;
  const share = rng();
  if (peakShape === 'even') return windowStart + share * width;
  const rise = windowPeak - windowStart;
  const fall = width - rise;
  const isBefore = share < rise / width;
  // How far from the peak: 0 = at it, 1 = at the end of the window.
  const distance =
    1 -
    (isBefore
      ? Math.sqrt((share * width) / rise)
      : Math.sqrt(((1 - share) * width) / fall));
  const away = peakShape === 'sharp' ? distance ** 2 : distance;
  return isBefore ? windowPeak - away * rise : windowPeak + away * fall;
}
