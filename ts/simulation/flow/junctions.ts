import type { XY } from '../../math/serialization.js';
import { LANE_WIDTH_PX, worldPixelsToMeters } from '../../math/worldUnits.js';
import type {
  RoadLink,
  RoadNetwork,
  RoadNode,
} from '../../world/traffic/roadNetwork.js';
import {
  directionAt,
  rightOf,
  turnAngle,
} from '../../world/traffic/roadNetwork.js';

/** One way through a junction: from the end of a link into the next one. */
export interface Movement {
  id: number;
  node: number;
  from: number;
  to: number;
  /** Who goes first where two movements meet; equal = whoever comes first. */
  precedence: number;
  /** Movements whose path this one crosses. */
  crosses: readonly number[];
  /** Metres before the junction where a car waits for its turn. */
  setback: number;
  /** Metres behind the junction that a car has to leave free. */
  clearance: number;
  /**
   * Metres before the waiting line from where a driver asks to go. Whoever
   * has to give way decides late, when the others can be seen.
   */
  lookAhead: number;
  /**
   * Where the car comes from, seen along the road it drives into: 0 = from
   * behind, positive = from the right, negative = from the left (rad). Cars
   * from the right that enter the right lane do not meet those on its left.
   */
  side: number;
  /** Along a ring, which has to empty first, also in a jam. */
  onRing: boolean;
  /** Never stop on this junction: it would lock the others in. */
  keepsClear: boolean;
}

/** The rules of all junctions of a network. */
export interface JunctionRules {
  movements: readonly Movement[];
  /** Per link, in the order of its `nextLinks`: the movement, or `null` where
   * a car meets nobody and needs no permission. */
  movementsFrom: readonly (readonly (Movement | null)[])[];
  /**
   * Links between the carriageways of one wide junction. Nobody waits there:
   * four roads that cross have four of them in a ring, and a car waiting on
   * each would lock all of them in.
   */
  insideJunction: ReadonlySet<number>;
}

export interface JunctionSigns {
  /** Links that end at a traffic light. */
  lit: ReadonlySet<number>;
  /** Links that end at a "give way" or "stop" sign. */
  givesWay: ReadonlySet<number>;
}

/** A bigger road goes first. */
const ROAD_RANK: Readonly<Record<string, number>> = {
  motorway: 10,
  trunk: 9,
  primary: 8,
  secondary: 7,
  tertiary: 6,
  unclassified: 5,
  residential: 4,
  living_street: 2,
  service: 1,
  track: 0,
};
/** A slip road gives way to every ordinary street it can meet. */
const SLIP_ROAD_RANK = 3;
const UNKNOWN_ROAD_RANK = 4;
const RING_RANK = 20;
const LIT_RANK = 30;
/** Between the carriageways of a junction with lights: oncoming cars first. */
const INSIDE_LIT_RANK = 29;
/** Below every road without a sign. */
const GIVE_WAY_PENALTY = 15;

/** Extra room (m) between a waiting car and the lane it waits for. */
const LINE_GAP = 1;
/** Roads that meet at a sharp angle lie side by side for long: at most this
 * far (m) from the junction a car has to wait. */
const LONGEST_SETBACK = 15;
/** Two arms closer to a straight line than this are one road going on. */
const STRAIGHT_COSINE = Math.cos((30 * Math.PI) / 180);
/** A turn to the left is sharper than this. */
const LEFT_TURN_SINE = Math.sin((35 * Math.PI) / 180);
/** Entering and leaving cars of one road are this far apart (rad). */
const SIDE_ANGLE = 0.01;

/** The carriageways of one road are closer together than this (m). */
const WIDEST_JUNCTION = 32;

const LOOK_WHEN_GIVING_WAY = 12;
const LOOK_WHEN_EQUAL = 25;

/** Works out for every junction who crosses whom, and who goes first. */
export function compileJunctions(
  network: RoadNetwork,
  signs: JunctionSigns,
): JunctionRules {
  const { links, nodes } = network;
  const movements: Movement[] = [];
  const movementsFrom: (Movement | null)[][] = links.map((link) =>
    link.nextLinks.map(() => null),
  );
  for (const node of nodes) {
    const isFork = node.incoming.some((from) =>
      canCutAcross(links[from], links),
    );
    if (node.incoming.length < 2 && !isFork) continue;
    for (const movement of meetingMovements(node, network, signs)) {
      movement.id += movements.length;
      movementsFrom[movement.from][
        links[movement.from].nextLinks.indexOf(movement.to)
      ] = movement;
    }
    // Ids are per junction until here.
    const first = movements.length;
    for (const from of node.incoming) {
      for (const movement of movementsFrom[from]) {
        if (!movement) continue;
        movement.crosses = movement.crosses.map((id) => id + first);
        movements.push(movement);
      }
    }
  }
  return { movements, movementsFrom, insideJunction: findInside(links, signs) };
}

/** Short roads that lead back to themselves over at most three others. */
function findInside(
  links: readonly RoadLink[],
  { lit }: JunctionSigns,
): Set<number> {
  const isShort = ({ id, length, roundabout }: RoadLink): boolean =>
    // Where a light hangs inside, there is a place to wait at it.
    !roundabout &&
    !lit.has(id) &&
    worldPixelsToMeters(length) < WIDEST_JUNCTION;
  const leadsTo = (from: RoadLink, target: number, steps: number): boolean =>
    from.nextLinks.some(
      (next) =>
        next === target ||
        (steps > 1 &&
          isShort(links[next]) &&
          leadsTo(links[next], target, steps - 1)),
    );
  return new Set(
    links
      .filter((link) => isShort(link) && leadsTo(link, link.id, 4))
      .map(({ id }) => id),
  );
}

interface Path {
  from: RoadLink;
  to: RoadLink;
  /** Where the path enters and leaves a circle around the junction (rad). */
  enters: number;
  leaves: number;
  isLeft: boolean;
}

/** The movements of a junction that meet another one, ids counted from 0. */
function meetingMovements(
  node: RoadNode,
  { links, nodes }: RoadNetwork,
  signs: JunctionSigns,
): Movement[] {
  const paths = node.incoming.flatMap((from) =>
    links[from].nextLinks.map((to) => pathOf(links[from], links[to])),
  );
  const meets = (a: Path, b: Path): boolean =>
    a.from !== b.from && (a.to === b.to || areCrossing(a, b));
  const meeting = paths.filter(
    (path) =>
      canCutAcross(path.from, links) ||
      paths.some((other) => meets(path, other)),
  );
  const isLit = node.incoming.some((from) => signs.lit.has(from));
  const precedenceOf = ({ from, isLeft }: Path): number => {
    // Among roads of the same rank, a left turn lets oncoming cars pass.
    const turn = isLeft ? 1 : 0;
    if (signs.lit.has(from.id)) return LIT_RANK * 2 - turn;
    if (isLit && isBetweenLights(from, nodes, signs)) {
      return INSIDE_LIT_RANK * 2 - turn;
    }
    if (from.roundabout) return RING_RANK * 2;
    const sign = signs.givesWay.has(from.id) ? GIVE_WAY_PENALTY : 0;
    return (rankOf(from) - sign) * 2 - turn;
  };

  // Also who crosses nobody would stand in the way of the cars behind.
  const hasCrossing = meeting.some((path) =>
    meeting.some(
      (other) =>
        other.from !== path.from &&
        other.to !== path.to &&
        areCrossing(path, other),
    ),
  );
  return meeting.map((path, id) => {
    const { from, to } = path;
    const precedence = precedenceOf(path);
    const crosses = meeting.flatMap((other, index) =>
      other.from !== from && other.to !== to && areCrossing(path, other)
        ? [index]
        : [],
    );
    const isSlipRoad = isSlip(from) && crosses.length === 0;
    const strongest = Math.max(
      ...meeting
        .filter((other) => meets(path, other))
        .map((other) => precedenceOf(other)),
    );
    return {
      id,
      node: node.id,
      from: from.id,
      to: to.id,
      precedence,
      crosses,
      setback: Math.min(
        distanceToCrossRoads(node, from, links),
        worldPixelsToMeters(from.length) / 2,
      ),
      clearance: distanceToCrossRoads(node, to, links),
      lookAhead:
        // A slip road runs beside the main one: look for a gap from afar.
        precedence > strongest || isSlipRoad
          ? Infinity
          : precedence === strongest
            ? crosses.length > 0
              ? LOOK_WHEN_EQUAL
              : Infinity
            : LOOK_WHEN_GIVING_WAY,
      // Whoever turns right comes from the right.
      side: turnAngle(from, to),
      onRing: from.roundabout,
      keepsClear: hasCrossing || (to.roundabout && !from.roundabout),
    };
  });
}

/**
 * Where the lanes of one road can meet each other: a car may leave a ring, or
 * turn after it missed its lane, from another lane than the usual one.
 */
function canCutAcross(link: RoadLink, links: readonly RoadLink[]): boolean {
  const { lanes, nextLinks } = link;
  return (
    lanes > 1 &&
    (nextLinks.length > 1 ||
      nextLinks.some((next) => links[next].lanes < lanes))
  );
}

/** A short road that starts at the lights this junction belongs to. */
function isBetweenLights(
  link: RoadLink,
  nodes: readonly RoadNode[],
  { lit }: JunctionSigns,
): boolean {
  const LONGEST = 60;
  return (
    worldPixelsToMeters(link.length) < LONGEST &&
    nodes[link.from].incoming.some((before) => lit.has(before))
  );
}

function rankOf({ roadType }: RoadLink): number {
  if (roadType?.endsWith('_link')) return SLIP_ROAD_RANK;
  return ROAD_RANK[roadType ?? ''] ?? UNKNOWN_ROAD_RANK;
}

function isSlip({ roadType }: RoadLink): boolean {
  return roadType?.endsWith('_link') === true;
}

function pathOf(from: RoadLink, to: RoadLink): Path {
  const arrival = directionAt(from, 'end');
  const departure = directionAt(to, 'start');
  const right = rightOf(arrival);
  // Cars keep right: seen from the junction, a road is left on its right side
  // and entered from its left side.
  return {
    from,
    to,
    enters: Math.atan2(-arrival.y, -arrival.x) - SIDE_ANGLE,
    leaves: Math.atan2(departure.y, departure.x) + SIDE_ANGLE,
    isLeft: departure.x * right.x + departure.y * right.y < -LEFT_TURN_SINE,
  };
}

/** Two chords of a circle cross when their ends alternate around it. */
function areCrossing(a: Path, b: Path): boolean {
  const turn = (angle: number): number => {
    const full = 2 * Math.PI;
    return (((angle - a.enters) % full) + full) % full;
  };
  const split = turn(a.leaves);
  return turn(b.enters) < split !== turn(b.leaves) < split;
}

/** Metres from the middle of a junction to where a road is clear of others. */
function distanceToCrossRoads(
  node: RoadNode,
  link: RoadLink,
  links: readonly RoadLink[],
): number {
  // Both as seen from the junction.
  const own = armOf(node, link);
  let widest = 0;
  for (const id of [...node.incoming, ...node.outgoing]) {
    const other = links[id];
    if (other === link || other.id === link.opposite) continue;
    const arm = armOf(node, other);
    if (own.x * arm.x + own.y * arm.y < -STRAIGHT_COSINE) continue;
    const sine = Math.abs(own.x * arm.y - own.y * arm.x);
    const halfWidth = (other.roadLanes * LANE_WIDTH_PX) / 2;
    widest = Math.max(widest, halfWidth / Math.max(sine, 0.01));
  }
  return Math.min(worldPixelsToMeters(widest) + LINE_GAP, LONGEST_SETBACK);
}

function armOf(node: RoadNode, link: RoadLink): XY {
  if (link.from === node.id) return directionAt(link, 'start');
  const { x, y } = directionAt(link, 'end');
  return { x: -x, y: -y };
}
