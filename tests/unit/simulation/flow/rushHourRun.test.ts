import { describe, expect, it } from 'vitest';
import { Polygon } from '../../../../ts/math/primitives/polygon.js';
import { Point } from '../../../../ts/math/primitives/point.js';
import { mulberry32 } from '../../../../ts/math/utils.js';
import type { DemandBuilding } from '../../../../ts/simulation/flow/demand.js';
import {
  DEFAULT_RUSH_HOUR,
  RushHourRun,
} from '../../../../ts/simulation/flow/rushHourRun.js';
import type { RushHourWorld } from '../../../../ts/simulation/flow/rushHourRun.js';
import { graphOf } from './flowTestGraph.js';

/** 40 × 40 m, 20 m off the road at `x` metres. */
function house(x: number): DemandBuilding {
  const [left, top, size] = [(x - 20) * 14, 20 * 14, 40 * 14];
  const base = new Polygon([
    new Point(left, top),
    new Point(left + size, top),
    new Point(left + size, top + size),
    new Point(left, top + size),
  ]);
  return { base, center: new Point(left + size / 2, top + size / 2) };
}

const TOWN: RushHourWorld = {
  graph: graphOf({
    through: [
      [0, 0],
      [14000, 0],
    ],
    highwayType: 'primary',
    maxSpeed: 50,
    oneWay: true,
  }),
  buildings: [house(100), house(300), house(500)],
};

const runOf = (world: RushHourWorld, settings = DEFAULT_RUSH_HOUR) =>
  new RushHourRun(world, settings, () => mulberry32(1));

describe('RushHourRun', () => {
  it('has a morning by default: 8 to 9, one car per 380 m²', () => {
    expect(DEFAULT_RUSH_HOUR).toEqual({
      areaPerCar: 380,
      windowStart: 8 * 3600,
      windowEnd: 9 * 3600,
      windowPeak: 8 * 3600 + 20 * 60,
      peakShape: 'normal',
      exitShares: null,
      closedRoads: [],
    });
  });

  it('goes from all at home to all out of the city', () => {
    const run = runOf(TOWN);
    expect(run.problem).toBeNull();
    expect(run.exits).toBe(1);
    expect(run.hasStarted).toBe(false);
    const { total } = run.counts();
    expect(total).toBeGreaterThanOrEqual(12);
    expect(run.counts()).toEqual({
      time: 8 * 3600,
      total,
      waiting: 0,
      driving: 0,
      arrived: 0,
      freed: 0,
    });
    run.advance(1);
    expect(run.hasStarted).toBe(true);
    expect(run.isFinished).toBe(false);
    run.advance(2 * 3600);
    expect(run.isFinished).toBe(true);
    expect(run.counts().arrived).toBe(total);
  });

  it('repeats itself after a restart', () => {
    const run = runOf(TOWN);
    const departures = run.engine.trips.map((trip) => trip.departAt);
    run.advance(1800);
    const halfway = run.counts();
    run.restart(DEFAULT_RUSH_HOUR);
    expect(run.hasStarted).toBe(false);
    expect(run.engine.trips.map((trip) => trip.departAt)).toEqual(departures);
    run.advance(1800);
    expect(run.counts()).toEqual(halfway);
  });

  it('takes new settings at a restart', () => {
    const run = runOf(TOWN);
    const before = run.counts().total;
    run.restart({
      ...DEFAULT_RUSH_HOUR,
      areaPerCar: 190,
      windowStart: 7 * 3600,
      windowEnd: 7.5 * 3600,
      windowPeak: 7.1 * 3600,
    });
    expect(run.counts().total).toBeGreaterThan(before);
    expect(run.counts().time).toBe(7 * 3600);
    for (const { departAt } of run.engine.trips) {
      expect(departAt).toBeGreaterThanOrEqual(7 * 3600);
      expect(departAt).toBeLessThanOrEqual(7.5 * 3600);
    }
  });

  it('says why a world has no rush hour', () => {
    expect(runOf({ graph: graphOf(), buildings: [] }).problem).toBe('no-roads');
    const untyped = graphOf({
      through: [
        [0, 0],
        [14000, 0],
      ],
    });
    expect(runOf({ ...TOWN, graph: untyped }).problem).toBe('no-exits');
    const empty = runOf({ ...TOWN, buildings: [] });
    expect(empty.problem).toBe('no-cars');
    expect(empty.isFinished).toBe(false);
  });

  it('obeys the lights of the world and tells what they show', () => {
    const light = (x: number, y: number, direction: number) => ({
      type: 'light',
      center: { x: x * 14, y },
      directionVector: { x: direction, y: 0 },
    });
    // The second one looks against the one-way road, so it stops nobody.
    const markings = [
      { ...light(200, 0, 1), type: 'crossing' },
      light(600, 0, 1),
      light(700, 0, -1),
    ];
    const run = runOf({ ...TOWN, markings });
    expect(run.lightColors()).toEqual(['green', 'off']);
    const seen = new Set<string>();
    while (!run.isFinished && run.counts().time < 10 * 3600) {
      run.advance(1);
      seen.add(run.lightColors()[0]);
    }
    expect(run.isFinished).toBe(true);
    expect([...seen].sort()).toEqual(['green', 'red', 'yellow']);
    run.restart(DEFAULT_RUSH_HOUR);
    expect(run.lightColors()).toEqual(['green', 'off']);
  });

  it('counts the buildings that cannot send a car', () => {
    const run = runOf({ ...TOWN, buildings: [house(100), house(5000)] });
    expect(run.buildingsLeftOut).toBe(1);
  });
});

describe('RushHourRun: what can be changed between two runs', () => {
  const metres = (x: number, y: number): [number, number] => [x * 14, y * 14];
  const [A, B, C] = [metres(0, 0), metres(500, 0), metres(1000, 0)];
  const town: RushHourWorld = {
    graph: graphOf(
      { through: [A, B], highwayType: 'primary', name: 'Main' },
      { through: [B, C], highwayType: 'primary', ref: '4' },
      { through: [B, metres(500, 500)] },
    ),
    buildings: [house(100), house(300)],
  };

  it('names the exits and counts their cars', () => {
    const plans = runOf(town).exitPlans();
    expect(plans.map(({ name, point }) => [name, point.x])).toEqual([
      ['Main', 0],
      ['4', 14000],
    ]);
    expect(plans[0].cars).toBeGreaterThan(0);
    expect(plans[1].cars).toBe(0);
  });

  it('closes a road in both directions', () => {
    const run = runOf(town);
    const road = run.roadAt({ x: 250 * 14, y: 30 }, 100)!;
    expect(run.roadAt({ x: 250 * 14, y: 300 }, 100)).toBeUndefined();
    const sideStreet = [house(500)].map(({ base }) => ({
      base,
      center: new Point(500 * 14 + 200, 250 * 14),
    }));
    const other = runOf({ ...town, buildings: sideStreet });
    expect(other.exitPlans().map(({ cars }) => cars > 0)).toEqual([
      true,
      false,
    ]);
    other.restart({ ...DEFAULT_RUSH_HOUR, closedRoads: [road] });
    expect(other.exitPlans().map(({ cars }) => cars > 0)).toEqual([
      false,
      true,
    ]);
  });

  it('keeps a record that the next run does not touch', () => {
    const run = runOf(TOWN);
    while (!run.isFinished) run.advance(7);
    const { record } = run;
    const last = record.metrics.history.at(-1)!;
    expect(last.arrived).toBe(record.cars);
    expect(record.metrics.lastArrivalAt).toBeCloseTo(last.time);
    run.restart({ ...DEFAULT_RUSH_HOUR, areaPerCar: 760 });
    expect(record.metrics.history.at(-1)).toBe(last);
    expect(run.record.metrics.history).toHaveLength(1);
    expect(run.record.cars).toBeLessThan(record.cars);
    expect(record.settings.areaPerCar).toBe(380);
  });
});
