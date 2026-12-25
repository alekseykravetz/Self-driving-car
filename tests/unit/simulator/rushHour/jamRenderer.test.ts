import { describe, expect, it } from 'vitest';
import { mockCanvas2D } from '../../../helpers/mockCanvas2D.js';
import { CarPlacement } from '../../../../ts/simulation/flow/carPlacement.js';
import { FlowMetrics } from '../../../../ts/simulation/flow/flowMetrics.js';
import { compileRoadNetwork } from '../../../../ts/simulation/flow/roadNetwork.js';
import {
  drawPlacePins,
  drawRoadSpeeds,
} from '../../../../ts/simulator/rushHour/jamRenderer.js';
import {
  graphOf,
  linkBetween,
  metres as at,
} from '../../simulation/flow/flowTestGraph.js';

const [A, B, C, D] = [at(0, 0), at(100, 0), at(0, 500), at(100, 500)];
const AROUND_AB = { minX: -100, minY: -500, maxX: 2000, maxY: 500 };

describe('drawRoadSpeeds', () => {
  const network = compileRoadNetwork(
    graphOf(
      { through: [A, B], oneWay: true, lanes: 1 },
      { through: [C, D], oneWay: true, lanes: 1 },
    ),
  );
  const placement = new CarPlacement(network);
  const linesDrawn = (metrics: FlowMetrics): number => {
    const { ctx, calls } = mockCanvas2D();
    drawRoadSpeeds(ctx, placement, metrics, AROUND_AB, 1);
    return calls.filter(({ method }) => method === 'moveTo').length;
  };

  it('colours the roads in view that had traffic', () => {
    const metrics = new FlowMetrics(network);
    expect(linesDrawn(metrics)).toBe(0);
    metrics.spent[linkBetween(network, C, D).id] = 500;
    expect(linesDrawn(metrics)).toBe(0);
    metrics.spent[linkBetween(network, A, B).id] = 500;
    expect(linesDrawn(metrics)).toBe(1);
  });
});

describe('drawPlacePins', () => {
  it('numbers the places, the worst one on top, as large at any zoom', () => {
    for (const zoom of [1, 20]) {
      const { ctx, calls } = mockCanvas2D();
      drawPlacePins(
        ctx,
        [
          { x: 10, y: 20 },
          { x: 30, y: 40 },
        ],
        -1,
        zoom,
      );
      const texts = calls.filter(({ method }) => method === 'fillText');
      expect(texts.map(({ args }) => args)).toEqual([
        ['2', 30, 40],
        ['1', 10, 20],
      ]);
      const [arc] = calls.filter(({ method }) => method === 'arc');
      expect((arc.args[2] as number) / zoom).toBeCloseTo(11);
    }
  });
});
