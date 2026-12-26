import { worldPixelsToMeters } from '../../math/worldUnits.js';
import { CAR_LENGTH, CarState, NONE } from './flowEngine.js';
import type { FlowEngine } from './flowEngine.js';
import type { RoadNetwork } from '../../world/traffic/roadNetwork.js';
import { compileTrafficControl } from './trafficControl.js';
import type { TrafficControl } from './trafficControl.js';

/** Model seconds between two looks at the traffic. */
export const SAMPLE_SECONDS = 1;
/** Seconds between two points of the history. */
const HISTORY_SECONDS = 60;
/** Cars closer together than this (m, bumper to bumper) stand in one queue. */
const QUEUE_GAP = 20;
/** The first car of a queue stands at most this far (m) before the light or the
 * end of its road: the stop line can be well before the junction. */
const LINE_REACH = 40;
/** Slower than this share of the road's speed is queueing. */
const QUEUE_SPEED = 0.45;

const UNKNOWN = -2;
const IN_PROGRESS = -3;

export interface HistoryPoint {
  /** Seconds since midnight. */
  time: number;
  /** Cars on the road. */
  driving: number;
  /** Cars that have left the city so far. */
  arrived: number;
  /** Seconds that all cars together have lost so far. */
  lostSeconds: number;
  /** The same per link, where the cars were: `FlowMetrics.lost` back then. */
  lostByLink: Float32Array;
}

/**
 * Where a city loses time. Each second every car loses the share of its speed
 * that the traffic takes from it: a standing car a whole second, one that
 * drives half as fast as the road allows half of one.
 *
 * The time is counted twice over. `lost` is where the cars were, which colours
 * the roads. `blamed` is the road whose END holds them up: a queue that grows
 * back over five streets is one jam, and its cause is at its head.
 */
export class FlowMetrics {
  /** Per link: seconds that all cars together spent on it, and lost on it. */
  readonly spent: Float64Array;
  readonly lost: Float64Array;
  /** Per link: seconds lost, anywhere, by those who queued for its end. */
  readonly blamed: Float64Array;
  /** Per link: the longest queue before its end (m), and when that was. */
  readonly longestQueue: Float64Array;
  readonly longestQueueAt: Float64Array;
  /** One point a minute from the start of the run, and one at its end. */
  readonly history: HistoryPoint[] = [];

  /** When the last car so far left the city (seconds since midnight). */
  lastArrivalAt = NaN;

  #lostSeconds = 0;
  #arrived = 0;
  #length: Float64Array;
  /** Per link: metres from its start to its light, or to its end. */
  #line: Float64Array;
  #roadSpeed: Float64Array;
  /** Per lane: its link. */
  #linkOf: Int32Array;
  /** Per lane, for one sample: the link that holds its first car up, and the
   * metres of queue between the end of that link and the end of the lane; NaN
   * = there are gaps in that queue, or its cars are moving. */
  #head: Int32Array;
  #distance: Float64Array;

  /** @param control - Its lights are where queues begin on their roads. */
  constructor(
    network: RoadNetwork,
    { signals }: Pick<TrafficControl, 'signals'> = compileTrafficControl(
      network,
    ),
  ) {
    const { links } = network;
    const perLink = (): Float64Array => new Float64Array(links.length);
    this.spent = perLink();
    this.lost = perLink();
    this.blamed = perLink();
    this.longestQueue = perLink();
    this.longestQueueAt = perLink();
    this.#length = Float64Array.from(links, ({ length }) =>
      worldPixelsToMeters(length),
    );
    this.#line = this.#length.map((length, link) =>
      Number.isNaN(signals.stopAt[link]) ? length : signals.stopAt[link],
    );
    this.#roadSpeed = Float64Array.from(
      links,
      ({ speedKmh }) => speedKmh / 3.6,
    );
    // Lanes are numbered as in `LanePlan`.
    this.#linkOf = Int32Array.from(
      links.flatMap(({ id, lanes }) => Array<number>(lanes).fill(id)),
    );
    const lanes = this.#linkOf.length;
    this.#head = new Int32Array(lanes);
    this.#distance = new Float64Array(lanes);
  }

  /** How fast the cars drove on a link: 1 = freely, NaN = nobody did. */
  speedShare(link: number): number {
    return 1 - this.lost[link] / this.spent[link];
  }

  /** Looks at the traffic once; to be called every `SAMPLE_SECONDS`. */
  sample(engine: FlowEngine): void {
    this.#head.fill(UNKNOWN);
    for (let lane = 0; lane < this.#head.length; lane++) {
      if (engine.firstIn(lane) !== NONE) this.#sampleLane(engine, lane);
    }
    for (let car = 0; car < engine.state.length; car++) {
      // Its street is full: whatever holds that up holds this car up too.
      if (engine.state[car] !== CarState.Waiting) continue;
      const head = this.#headOf(engine, engine.lane[car]);
      this.blamed[head] += SAMPLE_SECONDS;
      this.#lostSeconds += SAMPLE_SECONDS;
    }
    this.#remember(engine);
  }

  #remember(engine: FlowEngine): void {
    const { time } = engine;
    const states = engine.countStates();
    const arrived = states[CarState.Arrived];
    if (arrived > this.#arrived) this.lastArrivalAt = time;
    const isEnd = arrived > this.#arrived && arrived === engine.trips.length;
    this.#arrived = arrived;
    const last = this.history.at(-1);
    const isDue = !last || time - last.time >= HISTORY_SECONDS - 1e-6;
    if (!isDue && !isEnd) return;
    this.history.push({
      time,
      driving: states[CarState.Driving],
      arrived,
      lostSeconds: this.#lostSeconds,
      lostByLink: Float32Array.from(this.lost),
    });
  }

  #sampleLane(engine: FlowEngine, lane: number): void {
    const head = this.#headOf(engine, lane);
    let link = NONE;
    let lost = 0;
    let car = engine.firstIn(lane);
    for (; car !== NONE; car = engine.carBehind(car)) {
      link = engine.link[car];
      this.spent[link] += SAMPLE_SECONDS;
      lost += Math.max(0, 1 - this.#share(engine, car)) * SAMPLE_SECONDS;
    }
    this.lost[link] += lost;
    this.blamed[head] += lost;
    this.#lostSeconds += lost;

    const tail = this.#endOfQueue(engine, lane);
    if (tail === NONE) return;
    const queue =
      this.#distance[lane] +
      (head === link ? this.#line : this.#length)[link] -
      engine.position[tail] +
      CAR_LENGTH;
    if (queue > this.longestQueue[head]) {
      this.longestQueue[head] = queue;
      this.longestQueueAt[head] = engine.time;
    }
  }

  /** Speed as a share of the road's. */
  #share(engine: FlowEngine, car: number): number {
    return engine.speed[car] / this.#roadSpeed[engine.link[car]];
  }

  /** The link at whose end the queue in a lane begins. */
  #headOf(engine: FlowEngine, lane: number): number {
    if (this.#head[lane] >= 0) return this.#head[lane];
    const link = this.#linkOf[lane];
    // A ring of queues that wait for each other: each keeps its own.
    if (this.#head[lane] === IN_PROGRESS) return link;
    this.#head[lane] = IN_PROGRESS;
    this.#distance[lane] = 0;
    let head = link;
    const next = this.#laneThatIsFull(engine, lane);
    if (next !== NONE) {
      head = this.#headOf(engine, next);
      const isStanding = this.#endOfQueue(engine, next) === engine.lastIn(next);
      this.#distance[lane] = isStanding
        ? this.#distance[next] + this.#line[this.#linkOf[next]]
        : NaN;
    }
    return (this.#head[lane] = head);
  }

  /**
   * The next lane, if both are full of cars up to its end or beyond: then what
   * holds that one up holds this one up too.
   */
  #laneThatIsFull(engine: FlowEngine, lane: number): number {
    const first = engine.firstIn(lane);
    if (first === NONE || !this.#isDense(engine, first)) return NONE;
    const next = engine.nextLaneOf(first);
    if (next === NONE) return NONE;
    const last = engine.lastIn(next);
    if (last === NONE || this.#share(engine, last) >= QUEUE_SPEED) return NONE;
    const gap =
      this.#length[this.#linkOf[lane]] -
      engine.position[first] +
      engine.position[last] -
      CAR_LENGTH;
    if (gap >= QUEUE_GAP) return NONE;
    if (this.#headOf(engine, next) !== this.#linkOf[next]) return next;
    const atLine = this.#firstAtLine(engine, next);
    return atLine !== NONE && this.#isDense(engine, atLine) ? next : NONE;
  }

  /** Whether a car and all behind it in its lane follow each other closely, at
   * any speed. */
  #isDense(engine: FlowEngine, first: number): boolean {
    let car = first;
    let behind = engine.carBehind(car);
    while (behind !== NONE) {
      const rear = engine.position[car] - CAR_LENGTH;
      if (rear - engine.position[behind] >= QUEUE_GAP) return false;
      car = behind;
      behind = engine.carBehind(car);
    }
    return true;
  }

  /** The first car that waits at the light, or at the end of its road. */
  #firstAtLine(engine: FlowEngine, lane: number): number {
    const line = this.#line[this.#linkOf[lane]];
    let car = engine.firstIn(lane);
    // Those that are past the light drive on.
    while (car !== NONE && engine.position[car] > line) {
      car = engine.carBehind(car);
    }
    return car !== NONE && engine.position[car] >= line - LINE_REACH
      ? car
      : NONE;
  }

  /**
   * The last car of the queue that begins at the end of a lane, or behind the
   * queue of the next one; `NONE` = there is no queue. After `#headOf`.
   */
  #endOfQueue(engine: FlowEngine, lane: number): number {
    let end: number = NONE;
    const isBlocked = this.#head[lane] !== this.#linkOf[lane];
    let car = isBlocked
      ? engine.firstIn(lane)
      : this.#firstAtLine(engine, lane);
    let rearAhead = Infinity;
    for (; car !== NONE; car = engine.carBehind(car)) {
      const gap = rearAhead - engine.position[car];
      if (end !== NONE && gap >= QUEUE_GAP) break;
      if (this.#share(engine, car) >= QUEUE_SPEED) break;
      rearAhead = engine.position[car] - CAR_LENGTH;
      end = car;
    }
    return end;
  }
}
