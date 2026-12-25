import { describe, expect, it } from 'vitest';
import type { HistoryPoint } from '../../../../ts/simulation/flow/flowMetrics.js';
import { FlowMetrics } from '../../../../ts/simulation/flow/flowMetrics.js';
import { compileRoadNetwork } from '../../../../ts/simulation/flow/roadNetwork.js';
import {
  changeBand,
  compareRuns,
} from '../../../../ts/simulation/flow/runComparison.js';
import type { RunRecord } from '../../../../ts/simulation/flow/rushHourRun.js';
import { DEFAULT_RUSH_HOUR } from '../../../../ts/simulation/flow/rushHourRun.js';
import { graphOf, metres as at } from './flowTestGraph.js';

const network = compileRoadNetwork(
  graphOf({ through: [at(0, 0), at(100, 0)], oneWay: true, lanes: 2 }),
);

/** A run of 10 cars; each point: minute, cars on the road, arrived, lost. */
function recordOf(...points: [number, number, number, number][]): RunRecord {
  const metrics = new FlowMetrics(network);
  for (const [minute, driving, arrived, lostSeconds] of points) {
    const point: HistoryPoint = {
      time: minute * 60,
      driving,
      arrived,
      lostSeconds,
      lostByLink: Float32Array.of(lostSeconds),
    };
    metrics.history.push(point);
    metrics.lastArrivalAt = point.time;
  }
  return { settings: DEFAULT_RUSH_HOUR, cars: 10, metrics };
}

describe('compareRuns', () => {
  const kept = recordOf(
    [0, 0, 0, 0],
    [1, 6, 1, 50],
    [2, 3, 6, 90],
    [3, 0, 10, 100],
  );

  it('compares a run under way with the kept one at the same time', () => {
    const { until, ...runs } = compareRuns(
      kept,
      recordOf([0, 0, 0, 0], [1, 4, 0, 20]),
    );
    expect(until).toBe(60);
    expect(runs.kept).toEqual({
      cars: 10,
      lostSeconds: 50,
      lostPerCar: 5,
      mostDriving: 6,
      arrived: 1,
      lastArrivalAt: null,
    });
    expect(runs.current.lostSeconds).toBe(20);
    expect([...runs.change]).toEqual([-30]);
  });

  it('compares whole runs when both are over, however long they took', () => {
    const { until, ...runs } = compareRuns(
      kept,
      recordOf([0, 0, 0, 0], [1, 9, 0, 80], [2, 9, 1, 200], [5, 0, 10, 400]),
    );
    expect(until).toBeNull();
    expect(runs.kept.lastArrivalAt).toBe(180);
    expect(runs.current.lastArrivalAt).toBe(300);
    expect([...runs.change]).toEqual([300]);
  });

  it('goes no further than a run that was kept before its end', () => {
    const early = recordOf([0, 0, 0, 0], [1, 6, 1, 50]);
    expect(compareRuns(early, kept).until).toBe(60);
    expect(compareRuns(early, kept).current.lostSeconds).toBe(50);
  });
});

describe('changeBand', () => {
  const band = (seconds: number) =>
    changeBand(network, Float32Array.of(seconds), 0);

  it('measures the change against the lanes of the road', () => {
    // 100 m with two lanes.
    expect([-9000, -2000, -500, 500, 2000, 9000].map(band)).toEqual([
      'much-less',
      'less',
      null,
      null,
      'more',
      'much-more',
    ]);
  });
});
