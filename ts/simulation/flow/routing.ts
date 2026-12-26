import { MinHeap } from '../../math/minHeap.js';
import type { RoadNetwork } from '../../world/traffic/roadNetwork.js';

/** A place where cars leave the city: the cut end of a major road. */
export interface CityExit {
  /** Id of the dead-end node. */
  node: number;
  /** Id of the link that leads out through it. */
  link: number;
}

/**
 * The way to one exit from everywhere: a car asks only "which link next?", so
 * thousands of cars share one tree and none searches for a path.
 */
export interface RouteTree {
  exit: CityExit;
  /** Per link id: the next link to take; -1 on the exit link itself and on a
   * link that has no way to this exit (tell them apart by `secondsToExit`). */
  nextLink: Int32Array;
  /** Per link id: free-flow seconds from the START of the link to the exit;
   * `Infinity` when there is no way. */
  secondsToExit: Float64Array;
}

/** Road types that carry traffic between cities. */
const MAJOR_ROADS = new Set([
  'motorway',
  'motorway_link',
  'trunk',
  'trunk_link',
  'primary',
  'primary_link',
  'secondary',
  'secondary_link',
]);

/**
 * The exits of an imported city. An import cuts the map at its border, so a
 * major road that continues outside ends there in a dead end; one that can
 * only be driven INTO the city (the other carriageway) is not an exit.
 */
export function findCityExits(network: RoadNetwork): CityExit[] {
  const exits: CityExit[] = [];
  for (const node of network.nodes) {
    if (node.roads !== 1 || node.incoming.length === 0) continue;
    const link = node.incoming[0];
    if (MAJOR_ROADS.has(network.links[link].roadType ?? '')) {
      exits.push({ node: node.id, link });
    }
  }
  return exits;
}

interface RouteCandidate {
  link: number;
  seconds: number;
}

/**
 * Fastest routes from every link to one exit: Dijkstra from the exit
 * backwards. It walks links, not nodes, so a forbidden turn stays forbidden.
 * @param closed - Links that nobody may turn into. Who lives on one of them can
 * still drive out.
 */
export function buildRouteTree(
  network: RoadNetwork,
  exit: CityExit,
  closed: ReadonlySet<number> = new Set(),
): RouteTree {
  const { links } = network;
  const nextLink = new Int32Array(links.length).fill(-1);
  const secondsToExit = new Float64Array(links.length).fill(Infinity);
  const isSettled = new Uint8Array(links.length);
  // Equal times are settled lowest id first, so the tree is repeatable.
  const frontier = new MinHeap<RouteCandidate>(
    (a, b) => a.seconds - b.seconds || a.link - b.link,
  );
  secondsToExit[exit.link] = links[exit.link].travelSeconds;
  frontier.push({ link: exit.link, seconds: secondsToExit[exit.link] });

  for (
    let candidate = frontier.pop();
    candidate !== undefined;
    candidate = frontier.pop()
  ) {
    const { link, seconds } = candidate;
    // A faster way pushes a new entry; the slower one is skipped here.
    if (isSettled[link]) continue;
    isSettled[link] = 1;
    if (closed.has(link)) continue;
    for (const previous of links[link].previousLinks) {
      const total = seconds + links[previous].travelSeconds;
      if (total >= secondsToExit[previous]) continue;
      secondsToExit[previous] = total;
      nextLink[previous] = link;
      frontier.push({ link: previous, seconds: total });
    }
  }
  return { exit, nextLink, secondsToExit };
}

/** One tree per exit, in the order of `exits`. */
export function buildRouteTrees(
  network: RoadNetwork,
  exits: readonly CityExit[],
  closed?: ReadonlySet<number>,
): RouteTree[] {
  return exits.map((exit) => buildRouteTree(network, exit, closed));
}

/**
 * The tree of the exit that is fastest to reach from a link, or `undefined`
 * when the link leads to none of them.
 */
export function fastestRouteTree(
  trees: readonly RouteTree[],
  link: number,
): RouteTree | undefined {
  let best: RouteTree | undefined;
  let bestSeconds = Infinity;
  for (const tree of trees) {
    if (tree.secondsToExit[link] < bestSeconds) {
      best = tree;
      bestSeconds = tree.secondsToExit[link];
    }
  }
  return best;
}
