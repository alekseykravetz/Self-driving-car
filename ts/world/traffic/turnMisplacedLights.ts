import type { Graph } from '../../math/graph/graph.js';
import { Point } from '../../math/primitives/point.js';
import { Light } from '../markings/light.js';
import type { Marking } from '../markings/marking.js';
import { compileRoadNetwork } from './roadNetwork.js';
import { compileSignals } from './signalPlan.js';

/**
 * Turns around the lights that face against a one-way road, with no road below
 * them that runs their way. The caller rebuilds their geometry.
 */
export function turnMisplacedLights(
  graph: Graph,
  markings: readonly Marking[],
): void {
  const lights = markings.filter((m): m is Light => m instanceof Light);
  if (lights.length === 0) return;
  const network = compileRoadNetwork(graph);
  const { linkOfLight } = compileSignals(network, lights);
  const lost = lights.filter((_, index) => linkOfLight[index] < 0);
  const turned = lost.map(({ center, directionVector: { x, y } }) => ({
    center,
    directionVector: new Point(-x, -y),
  }));
  const found = compileSignals(network, turned).linkOfLight;
  lost.forEach((light, index) => {
    if (found[index] < 0) return;
    light.directionVector = turned[index].directionVector;
    if (light.anchor) light.anchor.flipped = !light.anchor.flipped;
  });
}
