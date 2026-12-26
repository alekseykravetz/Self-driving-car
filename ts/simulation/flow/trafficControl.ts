import type { XY } from '../../math/serialization.js';
import { worldPixelsToMeters } from '../../math/worldUnits.js';
import { compileJunctions } from './junctions.js';
import type { JunctionRules } from './junctions.js';
import type { RoadNetwork } from '../../world/traffic/roadNetwork.js';
import { compileSignals } from '../../world/traffic/signalPlan.js';
import type { SignalLayout } from '../../world/traffic/signalPlan.js';

/** A light or a sign on a road. */
export interface RoadSign {
  center: XY;
  /** Unit vector: the way the traffic it is meant for is going. */
  directionVector: XY;
}

export interface RoadSigns {
  lights: readonly RoadSign[];
  /** "Give way" and "stop": no car has to stop on an empty road. */
  givesWay: readonly RoadSign[];
}

/** Everything that decides who goes first in a city. */
export interface TrafficControl {
  rules: JunctionRules;
  signals: SignalLayout;
}

/** A sign further than this (m) from the end of a road is not for its end. */
const SIGN_REACH = 30;

export function compileTrafficControl(
  network: RoadNetwork,
  { lights, givesWay }: RoadSigns = { lights: [], givesWay: [] },
): TrafficControl {
  const signals = compileSignals(network, lights);
  const nearEnd = (stopAt: Float64Array): Set<number> =>
    new Set(
      network.links
        .filter(
          ({ id, length }) =>
            worldPixelsToMeters(length) - stopAt[id] < SIGN_REACH,
        )
        .map(({ id }) => id),
    );
  return {
    signals,
    rules: compileJunctions(network, {
      lit: nearEnd(signals.stopAt),
      // A sign is found on its road the same way as a light.
      givesWay: nearEnd(compileSignals(network, givesWay).stopAt),
    }),
  };
}
