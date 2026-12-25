import { describe, expect, it } from 'vitest';
import type { Movement } from '../../../../ts/simulation/flow/junctions.js';
import type { RoadNetwork } from '../../../../ts/simulation/flow/roadNetwork.js';
import { compileRoadNetwork } from '../../../../ts/simulation/flow/roadNetwork.js';
import type { RoadSigns } from '../../../../ts/simulation/flow/trafficControl.js';
import { compileTrafficControl } from '../../../../ts/simulation/flow/trafficControl.js';
import type { TestRoad, Vertex } from './flowTestGraph.js';
import { graphOf, linkBetween, metres as at } from './flowTestGraph.js';

const CENTRE = at(0, 0);
const [WEST, EAST] = [at(-200, 0), at(200, 0)];
const [NORTH, SOUTH] = [at(0, -200), at(0, 200)];

/** Finds the movement between two arms, by their outer ends. */
function junctionOf(
  roads: TestRoad[],
  signs?: RoadSigns,
): (from: Vertex, to: Vertex) => Movement | null {
  const network: RoadNetwork = compileRoadNetwork(graphOf(...roads));
  const { rules } = compileTrafficControl(network, signs);
  return (from, to) => {
    const link = linkBetween(network, from, CENTRE);
    const next = linkBetween(network, CENTRE, to).id;
    return rules.movementsFrom[link.id][link.nextLinks.indexOf(next)];
  };
}

const arms = (...ends: Vertex[]): TestRoad[] =>
  ends.map((end) => ({ through: [end, CENTRE], highwayType: 'residential' }));

/** A light or sign for the traffic that comes from the west. */
const FOR_WEST = {
  center: { x: -6 * 14, y: 0 },
  directionVector: { x: 1, y: 0 },
};

describe('compileJunctions: who crosses whom', () => {
  const movement = junctionOf(arms(WEST, EAST, NORTH, SOUTH));
  const crosses = (a: Movement | null, b: Movement | null): boolean =>
    a!.crosses.includes(b!.id) && b!.crosses.includes(a!.id);

  it('two straight ways cross; oncoming ones do not', () => {
    expect(crosses(movement(WEST, EAST), movement(NORTH, SOUTH))).toBe(true);
    expect(crosses(movement(WEST, EAST), movement(EAST, WEST))).toBe(false);
  });

  it('a left turn crosses the oncoming traffic, a right turn nobody', () => {
    // y points down, so coming from the west, north is on the left.
    expect(crosses(movement(WEST, NORTH), movement(EAST, WEST))).toBe(true);
    expect(movement(WEST, SOUTH)!.crosses).toEqual([]);
  });

  it('nobody stops where others cross, not even a car that turns right', () => {
    expect(movement(WEST, SOUTH)!.keepsClear).toBe(true);
    expect(movement(WEST, NORTH)!.keepsClear).toBe(true);
    // Two roads that only become one: a queue may reach back through that.
    const merge = junctionOf(
      [WEST, NORTH, EAST].map((end, i) => ({
        through: i === 2 ? [CENTRE, end] : [end, CENTRE],
        oneWay: true,
      })),
    );
    expect(merge(WEST, EAST)!.keepsClear).toBe(false);
  });

  it('asks nothing of a car that can meet nobody', () => {
    const fork = junctionOf(
      [WEST, EAST, NORTH].map((end, i) => ({
        through: i === 0 ? [end, CENTRE] : [CENTRE, end],
        oneWay: true,
      })),
    );
    expect(fork(WEST, EAST)).toBeNull();
  });
});

describe('compileJunctions: who goes first', () => {
  it('oncoming traffic before a left turn', () => {
    const movement = junctionOf(arms(WEST, EAST, NORTH, SOUTH));
    expect(movement(EAST, WEST)!.precedence).toBeGreaterThan(
      movement(WEST, NORTH)!.precedence,
    );
  });

  it('the bigger road before the smaller one', () => {
    const movement = junctionOf([
      { through: [WEST, CENTRE], highwayType: 'residential' },
      { through: [NORTH, CENTRE], highwayType: 'secondary' },
      { through: [CENTRE, SOUTH], highwayType: 'secondary' },
    ]);
    const [side, main] = [movement(WEST, SOUTH)!, movement(NORTH, SOUTH)!];
    expect(main.precedence).toBeGreaterThan(side.precedence);
    // Who gives way decides late; who does not never slows down.
    expect(side.lookAhead).toBeLessThan(20);
    expect(main.lookAhead).toBe(Infinity);
  });

  it('every road before one with a "give way" sign, even a bigger one', () => {
    const roads: TestRoad[] = [
      { through: [WEST, CENTRE], highwayType: 'primary' },
      { through: [NORTH, CENTRE], highwayType: 'residential' },
      { through: [CENTRE, SOUTH], highwayType: 'residential' },
    ];
    const first = (signs?: RoadSigns): boolean => {
      const movement = junctionOf(roads, signs);
      return (
        movement(WEST, SOUTH)!.precedence > movement(NORTH, SOUTH)!.precedence
      );
    };
    expect(first()).toBe(true);
    expect(first({ lights: [], givesWay: [FOR_WEST] })).toBe(false);
  });

  it('the ring before the roads into it', () => {
    const movement = junctionOf([
      { through: [WEST, CENTRE], highwayType: 'primary', oneWay: true },
      { through: [NORTH, CENTRE], roundabout: true, oneWay: true },
      { through: [CENTRE, SOUTH], roundabout: true, oneWay: true },
    ]);
    const [entry, ring] = [movement(WEST, SOUTH)!, movement(NORTH, SOUTH)!];
    expect(ring.precedence).toBeGreaterThan(entry.precedence);
    expect(ring.onRing).toBe(true);
    // Nobody waits on the ring: it would lock the others in.
    expect(entry.keepsClear).toBe(true);
  });

  it('a road with a light before all that have none', () => {
    const movement = junctionOf(arms(WEST, NORTH, SOUTH), {
      lights: [FOR_WEST],
      givesWay: [],
    });
    expect(movement(WEST, SOUTH)!.precedence).toBeGreaterThan(
      movement(NORTH, SOUTH)!.precedence,
    );
  });
});

describe('compileJunctions: where a car waits', () => {
  const setback = (angle: number, lanes: number): number => {
    const radians = (angle * Math.PI) / 180;
    const other = at(
      -200 * Math.cos(radians),
      Math.round(-200 * Math.sin(radians)),
    );
    const movement = junctionOf([
      { through: [WEST, CENTRE], oneWay: true },
      { through: [other, CENTRE], oneWay: true, lanes },
      { through: [CENTRE, EAST], oneWay: true },
    ]);
    return movement(WEST, EAST)!.setback;
  };

  it('further from a wider road', () => {
    expect(setback(90, 4)).toBeGreaterThan(setback(90, 2) + 3);
  });

  it('further where the roads meet at a sharp angle, up to a limit', () => {
    expect(setback(35, 2)).toBeGreaterThan(setback(90, 2) + 1);
    expect(setback(5, 2)).toBeLessThanOrEqual(15);
  });
});
