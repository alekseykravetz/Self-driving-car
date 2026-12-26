import { carAngleFromDirection } from '../../math/direction.js';
import { Point } from '../../math/primitives/point.js';
import type { VisibleWorldRect } from '../../math/primitives/rect.js';
import type { XY } from '../../math/serialization.js';
import { LANE_WIDTH_PX, metersToWorldPixels } from '../../math/worldUnits.js';
import { CAR_LENGTH, CarState, NONE } from './flowEngine.js';
import type { FlowEngine } from './flowEngine.js';
import { laneOffset, rightOf } from '../../world/traffic/roadNetwork.js';
import type { RoadLink, RoadNetwork } from '../../world/traffic/roadNetwork.js';
import { speedBand } from './speedBands.js';

/** Where a car of the flow is drawn, in world pixels. */
export interface PlacedCar {
  /** The middle of the car. */
  x: number;
  y: number;
  /** Radians, 0 = up (`carAngleFromDirection`). */
  angle: number;
  /** Index into `SPEED_BANDS`. */
  band: number;
  /** The share of the road's speed that it does not reach: 1 = it stands. */
  lost: number;
}

/** A car starts and ends its turn at most this far (px) from the junction. */
const TURN_LENGTH = metersToWorldPixels(8);
/** A car can stick out of the box of its link by a turn and its own length. */
const LINK_MARGIN =
  TURN_LENGTH + metersToWorldPixels(CAR_LENGTH) + LANE_WIDTH_PX;
/** A corner this sharp is not cut to a point far outside the road. */
const MIN_MITER = 0.3;

/** The middle of one lane of a link. */
interface Lane {
  link: number;
  /** One more than there are pieces of road. */
  points: XY[];
  /** Per piece: unit vector along the road. */
  directions: XY[];
  /** Per point: pixels from the start, measured on the centreline. */
  distances: number[];
  /** Pixels before the end, and after the start, that belong to a turn. */
  turn: number;
  speed: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Turns the positions of a `FlowEngine` (metres along a link) into places on
 * the map. Cars go round junctions in a curve and drive over slowly into
 * another lane, although the engine moves them from one to the next at once.
 */
export class CarPlacement {
  /** Indexed by lane id: all lanes of the first link, from the left, etc. */
  #lanes: Lane[];

  constructor(network: RoadNetwork) {
    this.#lanes = network.links.flatMap((link) =>
      Array.from({ length: link.lanes }, (_, lane) => laneOf(link, lane)),
    );
  }

  /** The lanes that can be seen in `visible`, each with the id of its link. */
  lanesIn(visible: VisibleWorldRect): { link: number; points: XY[] }[] {
    return this.#lanes.filter((lane) => isSeen(lane, visible));
  }

  /** The cars on the road that can be seen in `visible`. */
  carsIn(engine: FlowEngine, visible: VisibleWorldRect): PlacedCar[] {
    const cars: PlacedCar[] = [];
    const back = 1 - engine.stepProgress;
    for (let car = 0; car < engine.state.length; car++) {
      if (engine.state[car] !== CarState.Driving) continue;
      const lane = this.#lanes[engine.lane[car]];
      if (!isSeen(lane, visible)) continue;
      const front = engine.position[car] - engine.moved[car] * back;
      cars.push(this.#place(engine, car, front, lane));
    }
    return cars;
  }

  /** The car between its two bumpers, both on the path. */
  #place(
    engine: FlowEngine,
    car: number,
    front: number,
    lane: Lane,
  ): PlacedCar {
    const head = this.#pointBesideLane(engine, car, front);
    const tail = this.#pointBesideLane(engine, car, front - CAR_LENGTH);
    const length = Math.hypot(head.x - tail.x, head.y - tail.y);
    const direction =
      length > 0
        ? new Point((head.x - tail.x) / length, (head.y - tail.y) / length)
        : new Point(lane.directions[0].x, lane.directions[0].y);
    return {
      x: (head.x + tail.x) / 2,
      y: (head.y + tail.y) / 2,
      angle: carAngleFromDirection(direction),
      band: speedBand(engine.speed[car], lane.speed),
      lost: Math.max(0, 1 - engine.speed[car] / lane.speed),
    };
  }

  /** Like `#pointOnPath`, for a car that may be between two lanes. */
  #pointBesideLane(engine: FlowEngine, car: number, position: number): XY {
    const { point, direction } = this.#pointOnPath(engine, car, position);
    const shift = engine.laneShift(car, engine.position[car] - position);
    if (shift === 0) return point;
    const right = rightOf(direction);
    return {
      x: point.x + right.x * shift * LANE_WIDTH_PX,
      y: point.y + right.y * shift * LANE_WIDTH_PX,
    };
  }

  /**
   * The place `position` metres along the car's link; a negative one is on the
   * link it came from.
   */
  #pointOnPath(engine: FlowEngine, car: number, position: number): Heading {
    let current = engine.lane[car];
    let next = engine.nextLaneOf(car);
    let previous = engine.previousLane[car];
    let distance = metersToWorldPixels(position);
    if (distance < 0 && previous !== NONE) {
      next = current;
      current = previous;
      previous = NONE;
      distance = Math.max(0, distance + lengthOf(this.#lanes[current]));
    }
    const lane = this.#lanes[current];
    const toEnd = lengthOf(lane) - distance;
    if (next !== NONE && toEnd < lane.turn) {
      return pointInTurn(lane, this.#lanes[next], 1 - toEnd / lane.turn);
    }
    if (previous !== NONE && distance < lane.turn) {
      return pointInTurn(this.#lanes[previous], lane, 1 + distance / lane.turn);
    }
    return pointOnLane(lane, distance);
  }
}

/** @param progress - 0 where the turn starts, 1 at the node, 2 at its end. */
function pointInTurn(from: Lane, to: Lane, progress: number): Heading {
  const start = pointOnLane(from, lengthOf(from) - from.turn);
  const end = pointOnLane(to, to.turn);
  const corner = cornerBetween(start, end);
  const t = progress / 2;
  const a = (1 - t) * (1 - t);
  const b = 2 * t * (1 - t);
  const c = t * t;
  return {
    point: {
      x: a * start.point.x + b * corner.x + c * end.point.x,
      y: a * start.point.y + b * corner.y + c * end.point.y,
    },
    direction: progress < 1 ? start.direction : end.direction,
  };
}

const isSeen = (lane: Lane, visible: VisibleWorldRect): boolean =>
  lane.maxX >= visible.minX &&
  lane.minX <= visible.maxX &&
  lane.maxY >= visible.minY &&
  lane.minY <= visible.maxY;

const lengthOf = (lane: Lane): number =>
  lane.distances[lane.distances.length - 1];

function laneOf(link: RoadLink, lane: number): Lane {
  const offset = laneOffset(link, lane);
  const { points: centre } = link;
  const directions: XY[] = [];
  const distances = [0];
  for (let i = 1; i < centre.length; i++) {
    const dx = centre[i].x - centre[i - 1].x;
    const dy = centre[i].y - centre[i - 1].y;
    const length = Math.hypot(dx, dy);
    directions.push(
      length > 0 ? { x: dx / length, y: dy / length } : { x: 0, y: -1 },
    );
    distances.push(distances[i - 1] + length);
  }
  const points = centre.map((point, i) => {
    const before = rightOf(directions[Math.max(0, i - 1)]);
    const after = rightOf(directions[Math.min(directions.length - 1, i)]);
    // Along the bisector, further out the sharper the corner.
    const cosine = before.x * after.x + before.y * after.y;
    const reach = offset / Math.max(MIN_MITER, 1 + cosine);
    return {
      x: point.x + (before.x + after.x) * reach,
      y: point.y + (before.y + after.y) * reach,
    };
  });
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  return {
    link: link.id,
    points,
    directions,
    distances,
    turn: Math.min(TURN_LENGTH, distances[distances.length - 1] / 2),
    speed: link.speedKmh / 3.6,
    minX: Math.min(...xs) - LINK_MARGIN,
    minY: Math.min(...ys) - LINK_MARGIN,
    maxX: Math.max(...xs) + LINK_MARGIN,
    maxY: Math.max(...ys) + LINK_MARGIN,
  };
}

interface Heading {
  point: XY;
  direction: XY;
}

/** Before the start and after the end the lane goes straight on. */
function pointOnLane(lane: Lane, distance: number): Heading {
  const { points, directions, distances } = lane;
  let piece = 0;
  while (piece < directions.length - 1 && distances[piece + 1] < distance) {
    piece++;
  }
  const length = distances[piece + 1] - distances[piece];
  const share = length > 0 ? (distance - distances[piece]) / length : 0;
  const from = points[piece];
  const to = points[piece + 1];
  return {
    point: {
      x: from.x + (to.x - from.x) * share,
      y: from.y + (to.y - from.y) * share,
    },
    direction: directions[piece],
  };
}

/** Where the two lanes would meet; halfway if they do not. */
function cornerBetween(start: Heading, end: Heading): XY {
  const dx = end.point.x - start.point.x;
  const dy = end.point.y - start.point.y;
  const cross =
    start.direction.x * end.direction.y - start.direction.y * end.direction.x;
  if (Math.abs(cross) > 0.05) {
    const ahead = (dx * end.direction.y - dy * end.direction.x) / cross;
    const beyond = (dx * start.direction.y - dy * start.direction.x) / cross;
    // The corner is ahead of the start, and the end is ahead of the corner.
    if (ahead >= 0 && beyond <= 0) {
      return {
        x: start.point.x + start.direction.x * ahead,
        y: start.point.y + start.direction.y * ahead,
      };
    }
  }
  return { x: start.point.x + dx / 2, y: start.point.y + dy / 2 };
}
