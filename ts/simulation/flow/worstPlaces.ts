import type { XY } from '../../math/serialization.js';
import { metersToWorldPixels } from '../../math/worldUnits.js';
import { streetNameOf } from '../../world/signageLanguage.js';
import type { FlowMetrics } from './flowMetrics.js';
import type { RoadLink, RoadNetwork } from './roadNetwork.js';
import type { TrafficControl } from './trafficControl.js';

/** What the cars wait for at a place. */
export type JamCause =
  | 'light'
  | 'ring'
  | 'narrow'
  | 'merge'
  | 'fork'
  | 'junction'
  | 'road';

/** A place that holds the traffic up: a junction, or the end of a road. */
export interface JamPlace {
  /** The road that waits there the longest. */
  link: number;
  point: XY;
  street: string | undefined;
  /** Another street at the same junction. */
  crossStreet: string | undefined;
  cause: JamCause;
  /** Seconds that all cars together lost because of this place. */
  lostSeconds: number;
  /** Metres, and seconds since midnight when it was that long. */
  longestQueue: number;
  longestQueueAt: number;
}

/** Roads that end closer together than this (px) end at one place. */
const SAME_PLACE = metersToWorldPixels(60);
/** Less than this (s, all cars together) is not worth a place in the list. */
const LEAST_LOST = 10 * 60;
/** So many places are kept per place asked for, until all roads are added. */
const SPARE_PLACES = 4;

/** The places that cost the city the most time, worst first. */
export function findWorstPlaces(
  network: RoadNetwork,
  metrics: FlowMetrics,
  { signals }: Pick<TrafficControl, 'signals'>,
  count: number,
): JamPlace[] {
  const { links, nodes } = network;
  const byLoss = links
    .filter(({ id }) => metrics.blamed[id] > 0)
    .sort((a, b) => metrics.blamed[b.id] - metrics.blamed[a.id]);
  const places: JamPlace[] = [];
  for (const link of byLoss) {
    const { point } = nodes[link.to];
    const lostSeconds = metrics.blamed[link.id];
    const longestQueue = metrics.longestQueue[link.id];
    const longestQueueAt = metrics.longestQueueAt[link.id];
    const hasLight = !Number.isNaN(signals.stopAt[link.id]);
    const place = places.find(
      (other) =>
        Math.hypot(other.point.x - point.x, other.point.y - point.y) <
        SAME_PLACE,
    );
    if (!place) {
      if (places.length >= count * SPARE_PLACES) continue;
      places.push({
        link: link.id,
        point,
        ...namesAt(network, link),
        cause: hasLight ? 'light' : causeAt(network, link),
        lostSeconds,
        longestQueue,
        longestQueueAt,
      });
      continue;
    }
    place.lostSeconds += lostSeconds;
    const { street, crossStreet } = namesAt(network, link);
    const names = [place.street, place.crossStreet, street, crossStreet];
    [place.street, place.crossStreet] = new Set(names.filter((name) => name));
    if (hasLight) place.cause = 'light';
    if (longestQueue > place.longestQueue) {
      place.longestQueue = longestQueue;
      place.longestQueueAt = longestQueueAt;
    }
  }
  return places
    .filter(({ lostSeconds }) => lostSeconds >= LEAST_LOST)
    .sort((a, b) => b.lostSeconds - a.lostSeconds)
    .slice(0, count);
}

function causeAt({ links, nodes }: RoadNetwork, link: RoadLink): JamCause {
  const { incoming, outgoing, roads } = nodes[link.to];
  const next = link.nextLinks.map((id) => links[id]);
  if (!link.roundabout && next.some(({ roundabout }) => roundabout)) {
    return 'ring';
  }
  if (outgoing.length === 1 && incoming.length > 1) return 'merge';
  if (incoming.length === 1 && outgoing.length > 1) return 'fork';
  if (next.length === 1 && next[0].lanes < link.lanes) return 'narrow';
  return roads > 2 ? 'junction' : 'road';
}

function namesAt(
  { links, nodes }: RoadNetwork,
  link: RoadLink,
): Pick<JamPlace, 'street' | 'crossStreet'> {
  const nameOf = ({ segments }: RoadLink): string | undefined =>
    segments
      .map((segment) => streetNameOf(segment) ?? segment.ref)
      .find((name) => name);
  const { incoming, outgoing } = nodes[link.to];
  const names = [...outgoing, ...incoming].map((id) => nameOf(links[id]));
  const street = nameOf(link);
  return {
    street,
    crossStreet: names.find((name) => name && name !== street),
  };
}
