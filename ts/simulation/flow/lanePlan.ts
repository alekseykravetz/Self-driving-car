import { worldPixelsToMeters } from '../../math/worldUnits.js';
import { turnAngle } from '../../world/traffic/roadNetwork.js';
import type { RoadLink, RoadNetwork } from '../../world/traffic/roadNetwork.js';
import type { RouteTree } from './routing.js';

/**
 * Which lane leads where. The world file has no turn lanes, so they are
 * derived: the leftmost lane turns left, the rightmost one right, and every
 * lane that goes on goes straight. Lanes of one road never cross each other in
 * a junction, except where cars leave a ring: they may do that from any lane.
 *
 * A lane id counts through all links; lane 0 of a link is its leftmost one.
 */
export interface LanePlan {
  /** Per link: the id of its leftmost lane; one more entry than links. */
  firstLane: Int32Array;
  /** Per lane: its link. */
  linkOf: Int32Array;
  /** Per lane, in the order of the link's `nextLinks`: where it leads. */
  ways: readonly (readonly (LaneWay | null)[])[];
}

/** The lanes a car may enter from one lane of the link before. */
export interface LaneWay {
  leftmost: number;
  rightmost: number;
  /** The usual one of them, when they are equally good. */
  usual: number;
}

/** The lanes of one route: what to do next, and for how long that works. */
export interface RouteLanes {
  /** Per lane: the lane to enter at its end; -1 = it does not lead there. */
  nextLane: Int32Array;
  /**
   * Per lane: metres a car can drive after the end of its link before it has
   * to change lanes; 0 = its own lane is already wrong. At most
   * `FAR_ENOUGH`.
   */
  reach: Float64Array;
}

const NONE = -1;
/** A road shorter than this (m) leaves no time to change lanes. */
const TOO_SHORT_TO_CHANGE = 20;
/** Nobody chooses a lane for something further away than this (m). */
export const FAR_ENOUGH = 500;
/** A road that bends less than this goes straight on (rad). */
const STRAIGHT_ANGLE = (60 * Math.PI) / 180;
/** A road of another type has to be this much straighter (rad). */
const OTHER_ROAD_PENALTY = (20 * Math.PI) / 180;

export function compileLanes({ links }: RoadNetwork): LanePlan {
  const firstLane = new Int32Array(links.length + 1);
  links.forEach((link, i) => (firstLane[i + 1] = firstLane[i] + link.lanes));
  const linkOf = new Int32Array(firstLane[links.length]);
  const ways: (LaneWay | null)[][] = [];
  for (const link of links) {
    linkOf.fill(link.id, firstLane[link.id], firstLane[link.id + 1]);
    const byTurn = waysOut(
      link,
      link.nextLinks.map((id) => links[id]),
    );
    for (let lane = 0; lane < link.lanes; lane++) {
      ways.push(
        byTurn.map((turn, i) => {
          const way = turn[lane];
          if (!way) return null;
          const start = firstLane[link.nextLinks[i]];
          return {
            leftmost: start + way.leftmost,
            rightmost: start + way.rightmost,
            usual: start + way.usual,
          };
        }),
      );
    }
  }
  return { firstLane, linkOf, ways };
}

/** The lanes of a link that take part in one turn, both ends included. */
interface LaneRange {
  from: number;
  to: number;
}

/** Per next link, per lane: the lanes it leads to, counted from 0. */
function waysOut(
  link: RoadLink,
  next: readonly RoadLink[],
): (LaneWay | undefined)[][] {
  const turns = next.map((to) => turnAngle(link, to));
  const ranges = lanesPerTurn(link, next, turns);
  return next.map((to, i) => {
    const { from, to: last } = ranges[i];
    const ways: (LaneWay | undefined)[] = [];
    if (link.roundabout && !to.roundabout) {
      for (let lane = 0; lane < link.lanes; lane++) {
        const only = Math.max(0, lane + to.lanes - link.lanes);
        ways[lane] = { leftmost: only, rightmost: only, usual: only };
      }
      return ways;
    }
    // The lanes that are too many on the other side open up on the left.
    const added = to.lanes - (last - from + 1);
    for (let lane = from; lane <= last; lane++) {
      const rightmost = lane - from + added;
      const leftmost = lane === from ? 0 : rightmost;
      const isLeftTurn = turns[i] < -STRAIGHT_ANGLE;
      ways[lane] = {
        leftmost,
        rightmost,
        usual: isLeftTurn ? leftmost : rightmost,
      };
    }
    return ways;
  });
}

function lanesPerTurn(
  link: RoadLink,
  next: readonly RoadLink[],
  turns: readonly number[],
): LaneRange[] {
  const last = link.lanes - 1;
  if (next.length === 0) return [];
  // From left to right.
  const order = next.map((_, i) => i).sort((a, b) => turns[a] - turns[b]);
  const bend = (i: number): number =>
    Math.abs(turns[i]) +
    (next[i].roadType === link.roadType ? 0 : OTHER_ROAD_PENALTY);
  const straight = order.reduce((best, i) => (bend(i) < bend(best) ? i : best));
  const place = order.indexOf(straight);
  const ranges: LaneRange[] = [];

  if (next.length === 2 && Math.abs(turns[straight]) > STRAIGHT_ANGLE) {
    // The road ends: half of it turns left, half right; a middle lane both.
    const half = Math.ceil(link.lanes / 2);
    const [left, right] = order;
    const leftLanes = Math.min(half, next[left].lanes);
    const rightLanes = Math.min(half, next[right].lanes);
    ranges[left] = { from: 0, to: leftLanes - 1 };
    ranges[right] = { from: link.lanes - rightLanes, to: last };
    return ranges;
  }

  // Lanes that do not go on straight belong to the turns; without a turn the
  // left one ends.
  const surplus = Math.max(0, link.lanes - next[straight].lanes);
  const hasLeft = place > 0;
  const hasRight = place < order.length - 1;
  const onLeft = !hasRight ? surplus : hasLeft ? Math.ceil(surplus / 2) : 0;
  const onRight = surplus - onLeft;
  order.forEach((i, position) => {
    if (position === place) {
      ranges[i] = { from: onLeft, to: last - onRight };
    } else if (position < place) {
      const lanes = Math.min(Math.max(1, onLeft), next[i].lanes);
      ranges[i] = { from: 0, to: lanes - 1 };
    } else {
      const lanes = Math.min(Math.max(1, onRight), next[i].lanes);
      ranges[i] = { from: link.lanes - lanes, to: last };
    }
  });
  return ranges;
}

/** Works out the lanes of a route, from its exit backwards. */
export function planRouteLanes(
  { links }: RoadNetwork,
  { firstLane, ways }: LanePlan,
  { exit, nextLink, secondsToExit }: RouteTree,
): RouteLanes {
  const lanes = firstLane[links.length];
  const nextLane = new Int32Array(lanes).fill(NONE);
  const reach = new Float64Array(lanes);
  const fromTheExit = links
    .filter(({ id }) => secondsToExit[id] < Infinity)
    .sort((a, b) => secondsToExit[a.id] - secondsToExit[b.id]);
  for (const { id, nextLinks } of fromTheExit) {
    if (id === exit.link) {
      reach.fill(FAR_ENOUGH, firstLane[id], firstLane[id + 1]);
      continue;
    }
    const next = nextLink[id];
    const turn = nextLinks.indexOf(next);
    const length = worldPixelsToMeters(links[next].length);
    const targets: number[] = [];
    for (let lane = firstLane[id]; lane < firstLane[id + 1]; lane++) {
      const way = ways[lane][turn];
      targets.push(way ? bestLaneOf(way, reach) : NONE);
    }
    // A wrong lane that is too short to leave is not even entered, if there is
    // another one.
    const isTrap = (lane: number): boolean =>
      lane === NONE || (reach[lane] === 0 && length < TOO_SHORT_TO_CHANGE);
    const hasChoice = !targets.every(isTrap);
    targets.forEach((target, i) => {
      if (target === NONE || (hasChoice && isTrap(target))) return;
      nextLane[firstLane[id] + i] = target;
      reach[firstLane[id] + i] = Math.min(FAR_ENOUGH, length + reach[target]);
    });
  }
  return { nextLane, reach };
}

/** The lane that stays right for longest. */
export function bestLaneOf(way: LaneWay, reach: Float64Array): number {
  let best = way.usual;
  for (let lane = way.leftmost; lane <= way.rightmost; lane++) {
    if (reach[lane] > reach[best]) best = lane;
  }
  return best;
}
