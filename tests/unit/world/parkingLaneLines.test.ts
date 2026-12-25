import { describe, it, expect } from 'vitest';
import { Point } from '../../../ts/math/primitives/point.js';
import { Segment } from '../../../ts/math/primitives/segment.js';
import {
  parkingLaneLines,
  ParkingLaneCache,
} from '../../../ts/world/parkingLaneLines.js';
import { WorldRoadMarkingsRenderer } from '../../../ts/world/worldRoadMarkingsRenderer.js';
import { mockCanvas2D } from '../../helpers/mockCanvas2D.js';

function road(length: number, sides: Partial<Segment>): Segment {
  const seg = new Segment(new Point(0, 0), new Point(length, 0));
  return Object.assign(seg, { lanes: 2 }, sides);
}

const asNumbers = (seg: Segment) =>
  parkingLaneLines(seg).map(([a, b]) =>
    [a.x, a.y, b.x, b.y].map((n) => Math.round(n) + 0),
  );

describe('parkingLaneLines', () => {
  it('draws the lane line and equal bay ticks on the right side', () => {
    // 2 lanes of 50 → driving edge at 50; parking lane 25 wide; 75 per bay.
    expect(asNumbers(road(150, { parkingRight: true }))).toEqual([
      [0, 50, 150, 50],
      [0, 50, 0, 75],
      [75, 50, 75, 75],
      [150, 50, 150, 75],
    ]);
  });

  it('mirrors the lines on the left side', () => {
    const left = asNumbers(road(150, { parkingLeft: true }));
    expect(left[0]).toEqual([0, -50, 150, -50]);
    expect(left[1]).toEqual([0, -50, 0, -75]);
  });

  it('stops at a road that meets it, only on the side it joins', () => {
    const main = road(300, { parkingLeft: true, parkingRight: true });
    // A 2-lane road leaves the far end towards +y (the right side): its near
    // border is at x = 250.
    const branch = new Segment(new Point(300, 0), new Point(300, 400));
    const lines = parkingLaneLines(main, [], [main, branch]);
    expect(lines[0][1].x).toBeCloseTo(250);
    expect(Math.max(...lines.slice(0, 5).map(([a]) => a.x))).toBeCloseTo(250);
    // The left side runs on past the T-junction.
    const left = lines.filter(([a]) => a.y < 0);
    expect(left[0][1].x).toBeCloseTo(300);
  });

  it('is not cut by a straight continuation', () => {
    const main = road(300, { parkingLeft: true, parkingRight: true });
    const next = new Segment(new Point(300, 0), new Point(600, 0));
    expect(parkingLaneLines(main, [], [main, next])).toEqual(
      parkingLaneLines(main),
    );
  });

  it('paints nothing when the junction leaves no room for a car', () => {
    const short = road(80, { parkingRight: true });
    const branch = new Segment(new Point(80, 0), new Point(80, 400));
    expect(parkingLaneLines(short, [], [branch])).toEqual([]);
  });

  it('is cached until the graph revision changes', () => {
    const main = road(300, { parkingRight: true });
    const branch = new Segment(new Point(300, 0), new Point(300, 400));
    const segments = [main, branch];
    const cache = new ParkingLaneCache();
    const first = cache.linesOf(main, segments, 0);
    expect(first[0][1].x).toBeCloseTo(250);
    expect(cache.linesOf(main, segments, 0)).toBe(first);
    branch.lanes = 4;
    expect(cache.linesOf(main, segments, 1)[0][1].x).toBeCloseTo(200);
  });

  it('draws both sides, and nothing without parking', () => {
    const both = road(150, { parkingLeft: true, parkingRight: true });
    expect(parkingLaneLines(both)).toHaveLength(8);
    expect(parkingLaneLines(road(150, {}))).toEqual([]);
  });
});

describe('WorldRoadMarkingsRenderer.drawParkingLanes', () => {
  it('strokes the bays in one path and writes no "P"', () => {
    const mock = mockCanvas2D();
    new WorldRoadMarkingsRenderer().drawParkingLanes(
      mock.ctx,
      [road(150, { parkingRight: true }), road(300, { parkingLeft: true })],
      parkingLaneLines,
    );
    const count = (m: string) =>
      mock.calls.filter((c) => c.method === m).length;
    expect(count('fillText')).toBe(0);
    expect(count('stroke')).toBe(1);
    expect(count('lineTo')).toBe(4 + 6);
  });

  it('draws nothing for roads without parking', () => {
    const mock = mockCanvas2D();
    new WorldRoadMarkingsRenderer().drawParkingLanes(
      mock.ctx,
      [road(150, {})],
      parkingLaneLines,
    );
    expect(mock.calls).toHaveLength(0);
  });
});
