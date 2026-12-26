import { worldPixelsToMeters } from '../../math/worldUnits.js';
import type { HistoryPoint } from './flowMetrics.js';
import type { RoadNetwork } from '../../world/traffic/roadNetwork.js';
import type { RunRecord } from './rushHourRun.js';

/** One run in numbers, up to a moment. */
export interface RunSummary {
  cars: number;
  /** Seconds that all cars together lost, and one car of them. */
  lostSeconds: number;
  lostPerCar: number;
  /** Cars that were on the road at the busiest moment. */
  mostDriving: number;
  arrived: number;
  /** When the last car left the city; `null` = some are still in it. */
  lastArrivalAt: number | null;
}

export interface RunComparison {
  /** Up to when both are compared; `null` = both from beginning to end. */
  until: number | null;
  kept: RunSummary;
  current: RunSummary;
  /** Per link: seconds that were lost there in this run and not in the kept
   * one; below 0 = the kept one lost more. */
  change: Float32Array;
}

/**
 * Sets two runs side by side, up to the same moment of the morning: as far as
 * both have come. A run that is over keeps its last numbers.
 */
export function compareRuns(
  kept: RunRecord,
  current: RunRecord,
): RunComparison {
  const open = [kept, current].filter((run) => !isOver(run));
  const until = open.length
    ? Math.min(...open.map(({ metrics }) => metrics.history.at(-1)!.time))
    : null;
  const [before, now] = [kept, current].map((run) => pointsUntil(run, until));
  const lostBefore = before.at(-1)?.lostByLink;
  const lostNow = now.at(-1)?.lostByLink;
  return {
    until,
    kept: summaryOf(kept, before),
    current: summaryOf(current, now),
    change: Float32Array.from(
      current.metrics.lost,
      (_, link) => (lostNow?.[link] ?? 0) - (lostBefore?.[link] ?? 0),
    ),
  };
}

const isOver = ({ cars, metrics }: RunRecord): boolean =>
  metrics.history.at(-1)!.arrived === cars;

function pointsUntil(
  { metrics: { history } }: RunRecord,
  until: number | null,
): HistoryPoint[] {
  return until === null
    ? history
    : history.filter(({ time }) => time <= until + 1e-6);
}

function summaryOf(run: RunRecord, points: HistoryPoint[]): RunSummary {
  const last = points.at(-1);
  const { cars, metrics } = run;
  const lostSeconds = last?.lostSeconds ?? 0;
  const arrived = last?.arrived ?? 0;
  return {
    cars,
    lostSeconds,
    lostPerCar: cars > 0 ? lostSeconds / cars : 0,
    mostDriving: Math.max(0, ...points.map(({ driving }) => driving)),
    arrived,
    lastArrivalAt: arrived === cars ? metrics.lastArrivalAt : null,
  };
}

/** How much more or less time a road costs than before. */
export type ChangeBand = 'much-less' | 'less' | 'more' | 'much-more';

/** Seconds per metre of lane: a standing queue takes a minute for the first,
 * and five for the second. */
const SOME_CHANGE = 8;
const MUCH_CHANGE = 40;
/** Seconds, all cars together: less is chance, on however short a road. */
const LEAST_CHANGE = 120;

/** `null` = about the same as before. */
export function changeBand(
  { links }: RoadNetwork,
  change: Float32Array,
  link: number,
): ChangeBand | null {
  const seconds = change[link];
  const { length, lanes } = links[link];
  const size = Math.abs(seconds) / (worldPixelsToMeters(length) * lanes);
  if (Math.abs(seconds) < LEAST_CHANGE || size < SOME_CHANGE) return null;
  if (seconds < 0) return size < MUCH_CHANGE ? 'less' : 'much-less';
  return size < MUCH_CHANGE ? 'more' : 'much-more';
}
