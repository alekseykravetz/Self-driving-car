import type { XY } from '../../math/serialization.js';
import { StaticIndex } from '../../math/staticIndex.js';
import {
  LANE_WIDTH_PX,
  metersToWorldPixels,
  worldPixelsToMeters,
} from '../../math/worldUnits.js';
import type { RoadLink, RoadNetwork } from './roadNetwork.js';

/** What the plan reads of a traffic light (`ts/world/markings/light.ts`). */
export interface SignalLight {
  center: XY;
  /** Unit vector: the way the traffic it stops is going. */
  directionVector: XY;
}

export type SignalColor = 'off' | 'green' | 'yellow' | 'red';

/** The links that have green together; none = pedestrians only. */
export type SignalPhase = readonly number[];

/** Where the lights of a city stop the traffic, and which belong together. */
export interface SignalLayout {
  /** Per link: metres from its start to its light; `NaN` = no light. */
  stopAt: Float64Array;
  /** Per light: the link it stops, or -1 when no road runs its way. */
  linkOfLight: readonly number[];
  /** One entry per junction: its phases, in the order they get green. */
  junctions: readonly (readonly SignalPhase[])[];
}

/** Lights closer together than this (m) stand at the same junction. */
const JUNCTION_RADIUS = metersToWorldPixels(45);
/**
 * A light belongs to a road when it hangs above one of its lanes: an import
 * puts it on the centreline, the editor on the centre of a lane.
 */
const reachOf = ({ roadLanes }: RoadLink): number =>
  Math.max(30, ((roadLanes - 1) / 2) * LANE_WIDTH_PX + 5);
/** Largest angle between a light and its road, and within one phase. */
const SAME_WAY_COSINE = Math.cos((40 * Math.PI) / 180);

/** One straight piece of a link. */
interface Piece {
  link: RoadLink;
  start: XY;
  end: XY;
  /** World pixels from the start of the link. */
  offset: number;
}

/**
 * Finds the road every light stops and groups the lights into junctions. A
 * light of an import controls one approach; roads that meet head-on share a
 * phase. A junction with a single phase gets a second one for pedestrians, or
 * its light would never turn red.
 */
export function compileSignals(
  network: RoadNetwork,
  lights: readonly SignalLight[],
): SignalLayout {
  const { links } = network;
  const stopAt = new Float64Array(links.length).fill(NaN);
  const linkOfLight: number[] = [];
  /** Per link with a light: the index of the one that counts. */
  const lightOfLink = new Map<number, number>();
  const pieces = lights.length > 0 ? indexPieces(links) : undefined;
  lights.forEach((light, index) => {
    const found = pieces && nearestRoad(pieces, light);
    linkOfLight.push(found?.link ?? -1);
    if (!found) return;
    // Two lights on one approach: the one nearer the junction counts.
    if (stopAt[found.link] >= found.position) return;
    stopAt[found.link] = found.position;
    lightOfLink.set(found.link, index);
  });

  const lit = [...lightOfLink.values()].sort((x, y) => x - y);
  const junctions = groupByDistance(lit.map((index) => lights[index])).map(
    (group) =>
      phasesOf(
        group.map((index) => lit[index]),
        lights,
        linkOfLight,
      ),
  );
  return { stopAt, linkOfLight, junctions };
}

function indexPieces(links: readonly RoadLink[]): StaticIndex<Piece> {
  const pieces: Piece[] = [];
  for (const link of links) {
    let offset = 0;
    link.segments.forEach((segment, i) => {
      pieces.push({
        link,
        start: link.points[i],
        end: link.points[i + 1],
        offset,
      });
      offset += segment.length();
    });
  }
  return new StaticIndex(pieces, ({ link, start, end }, out) => {
    const reach = reachOf(link);
    out.minX = Math.min(start.x, end.x) - reach;
    out.minY = Math.min(start.y, end.y) - reach;
    out.maxX = Math.max(start.x, end.x) + reach;
    out.maxY = Math.max(start.y, end.y) + reach;
  });
}

function nearestRoad(
  pieces: StaticIndex<Piece>,
  { center, directionVector }: SignalLight,
): { link: number; position: number } | undefined {
  let best: { link: number; position: number } | undefined;
  let bestDistance = Infinity;
  for (const piece of pieces.queryNear(center.x, center.y, 0)) {
    const { start, end } = piece;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy);
    const cosine =
      (dx * directionVector.x + dy * directionVector.y) / (length || 1);
    if (cosine < SAME_WAY_COSINE) continue;
    const share = Math.min(
      1,
      Math.max(
        0,
        ((center.x - start.x) * dx + (center.y - start.y) * dy) /
          (length * length),
      ),
    );
    const distance = Math.hypot(
      start.x + share * dx - center.x,
      start.y + share * dy - center.y,
    );
    if (distance >= Math.min(bestDistance, reachOf(piece.link))) continue;
    bestDistance = distance;
    best = {
      link: piece.link.id,
      position: worldPixelsToMeters(piece.offset + share * length),
    };
  }
  return best;
}

/** Groups of indices: everything within reach of another one of its group. */
function groupByDistance(lights: readonly SignalLight[]): number[][] {
  const index = new StaticIndex(
    lights.map((light, id) => ({ light, id })),
    ({ light: { center } }, out) => {
      out.minX = out.maxX = center.x;
      out.minY = out.maxY = center.y;
    },
  );
  const isGrouped = new Uint8Array(lights.length);
  const groups: number[][] = [];
  lights.forEach((_, first) => {
    if (isGrouped[first]) return;
    isGrouped[first] = 1;
    const group = [first];
    // The group grows while it is walked.
    for (const member of group) {
      const { x, y } = lights[member].center;
      for (const { light, id } of index.queryNear(x, y, JUNCTION_RADIUS)) {
        if (isGrouped[id]) continue;
        if (
          Math.hypot(light.center.x - x, light.center.y - y) > JUNCTION_RADIUS
        )
          continue;
        isGrouped[id] = 1;
        group.push(id);
      }
    }
    groups.push(group.sort((a, b) => a - b));
  });
  return groups;
}

/** Lights that look the same or the opposite way share a phase. */
function phasesOf(
  group: readonly number[],
  lights: readonly SignalLight[],
  linkOfLight: readonly number[],
): SignalPhase[] {
  const phases: { axis: XY; links: number[] }[] = [];
  for (const index of group) {
    const axis = lights[index].directionVector;
    const link = linkOfLight[index];
    const phase = phases.find(
      (other) =>
        Math.abs(other.axis.x * axis.x + other.axis.y * axis.y) >
        SAME_WAY_COSINE,
    );
    if (phase) phase.links.push(link);
    else phases.push({ axis, links: [link] });
  }
  const links = phases.map((phase) => phase.links);
  return links.length === 1 ? [links[0], []] : links;
}

/** Seconds. A green ends when nobody comes any more, or after the longest. */
const SHORTEST_GREEN = 7;
const LONGEST_GREEN = 40;
/** Every green where nobody reports the cars that come. */
const FIXED_GREEN = 15;
const PEDESTRIAN_GREEN = 12;
const YELLOW = 3;
/** Everybody has red while the junction empties. */
const CLEARANCE = 2;

const Stage = { Green: 0, Yellow: 1, Clearance: 2 } as const;

/** One junction: whose turn it is, and for how long already. */
interface JunctionClock {
  phases: readonly SignalPhase[];
  phase: number;
  nextPhase: number;
  stage: (typeof Stage)[keyof typeof Stage];
  elapsed: number;
}

/**
 * The running lights. Like most city signals they react to traffic: a phase
 * keeps its green while cars keep coming, but not longer than
 * `LONGEST_GREEN` when somebody else waits, and an empty road gets no turn.
 * Without word of the traffic every phase gets `FIXED_GREEN` in turn.
 */
export class Signals {
  readonly layout: SignalLayout;
  #clocks: JunctionClock[];
  /** Per link: what its light shows. */
  #colors: SignalColor[];

  constructor(layout: SignalLayout) {
    this.layout = layout;
    this.#colors = Array.from(layout.stopAt, (at) =>
      Number.isNaN(at) ? 'off' : 'red',
    );
    this.#clocks = layout.junctions.map((phases) => ({
      phases,
      phase: 0,
      nextPhase: 0,
      stage: Stage.Green,
      elapsed: 0,
    }));
    for (const clock of this.#clocks) this.#show(clock);
  }

  /** `off` on a link without a light. */
  colorOf(link: number): SignalColor {
    return this.#colors[link];
  }

  /** What a light of the list given to `compileSignals` shows. */
  colorOfLight(index: number): SignalColor {
    const link = this.layout.linkOfLight[index];
    return link === undefined || link < 0 ? 'off' : this.#colors[link];
  }

  /**
   * @param isWanted - Whether a car is close to the light of a link; leave it
   *   out where the cars are not known.
   */
  step(seconds: number, isWanted?: (link: number) => boolean): void {
    for (const clock of this.#clocks) {
      clock.elapsed += seconds;
      const stage = clock.stage;
      this.#advance(clock, isWanted);
      if (clock.stage !== stage) this.#show(clock);
    }
  }

  #advance(clock: JunctionClock, isWanted?: (link: number) => boolean): void {
    const { phases, phase, stage, elapsed } = clock;
    // Sums of 0.2 fall a rounding error short.
    const hasLasted = (seconds: number): boolean => elapsed > seconds - 1e-6;
    const enter = (next: JunctionClock['stage']): void => {
      clock.stage = next;
      clock.elapsed = 0;
    };
    if (stage === Stage.Yellow) {
      if (hasLasted(YELLOW)) enter(Stage.Clearance);
      return;
    }
    if (stage === Stage.Clearance) {
      if (!hasLasted(CLEARANCE)) return;
      clock.phase = clock.nextPhase;
      enter(Stage.Green);
      return;
    }
    const links = phases[phase];
    const isForPedestrians = links.length === 0;
    if (!hasLasted(isForPedestrians ? PEDESTRIAN_GREEN : SHORTEST_GREEN)) {
      return;
    }
    const isOver =
      isForPedestrians ||
      hasLasted(isWanted ? LONGEST_GREEN : FIXED_GREEN) ||
      (isWanted !== undefined && !links.some(isWanted));
    if (!isOver) return;
    for (let i = 1; i < phases.length; i++) {
      const next = (phase + i) % phases.length;
      const isNeeded =
        isForPedestrians ||
        !isWanted ||
        phases[next].length === 0 ||
        phases[next].some(isWanted);
      if (!isNeeded) continue;
      clock.nextPhase = next;
      enter(isForPedestrians ? Stage.Clearance : Stage.Yellow);
      return;
    }
  }

  #show({ phases, phase, stage }: JunctionClock): void {
    phases.forEach((links, index) => {
      const color: SignalColor =
        index !== phase || stage === Stage.Clearance
          ? 'red'
          : stage === Stage.Yellow
            ? 'yellow'
            : 'green';
      for (const link of links) this.#colors[link] = color;
    });
  }
}
