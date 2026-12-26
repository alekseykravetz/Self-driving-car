import { worldPixelsToMeters } from '../../math/worldUnits.js';
import {
  approachAcceleration,
  brakingDistance,
  followingAcceleration,
  STANDSTILL_GAP,
} from './carFollowing.js';
import type { Trip } from './demand.js';
import { JunctionControl } from './junctionControl.js';
import { LaneChanges, politely } from './laneChange.js';
import type { CarAhead } from './laneChange.js';
import { compileLanes, planRouteLanes } from './lanePlan.js';
import type { LanePlan, RouteLanes } from './lanePlan.js';
import type { RoadLink, RoadNetwork } from '../../world/traffic/roadNetwork.js';
import type { RouteTree } from './routing.js';
import { Signals } from '../../world/traffic/signalPlan.js';
import type { SignalColor } from '../../world/traffic/signalPlan.js';
import { compileTrafficControl } from './trafficControl.js';
import type { TrafficControl } from './trafficControl.js';

/** Model seconds per step. Playing faster means more steps, not longer ones. */
export const TICK_SECONDS = 0.2;
/** Bumper to bumper (m). */
export const CAR_LENGTH = 4.5;

export const CarState = {
  /** At home; the departure time has not come. */
  Pending: 0,
  /** Wants to leave, but the street in front of the house is full. */
  Waiting: 1,
  Driving: 2,
  Arrived: 3,
} as const;

/** A car stops this far (m) before a line it may not cross. */
const LINE_MARGIN = 0.01;
/** A driver looks this far (m) along a lane before changing into it. */
const LOOK_AHEAD = 100;
/** Seconds, and metres, a car takes to drive over into the next lane. */
const CHANGE_SECONDS = 2.5;
const SHORTEST_CHANGE = 4;
const USUAL_SHORTEST_CHANGE = 7;
const LONGEST_CHANGE = 40;
/** After this long (s) at the end of a wrong lane a car turns from there. */
const LATE_TURN = 10;
/** Slower than this (m/s), a car stands. */
const STANDING_SPEED = 0.5;
/** A car from a house keeps right, if that is right for this long (m). */
const RIGHT_FOR_A_HOUSE = 80;
/** The end of a link is watched from this much (m) before braking has to start. */
const JUNCTION_MARGIN = 10;
/** "No link", in `previousLink` and `nextLinkOf`. */
export const NONE = -1;

/**
 * Moves the cars of the traffic flow. Every car drives its trip's route,
 * keeps its distance to the car ahead, and is told the rest: `LaneChanges`
 * decides who changes lanes, `JunctionControl` who may cross a junction.
 *
 * Lengths are in metres, times in seconds. Cars are indices into `trips`;
 * the state lives in typed arrays, so a step allocates next to nothing.
 */
export class FlowEngine {
  readonly trips: readonly Trip[];
  /** Per car: a `CarState`. */
  readonly state: Uint8Array;
  /** Per car: the link it is on, or will start on. */
  readonly link: Int32Array;
  /** Per car: the id of its lane (see `LanePlan`). */
  readonly lane: Int32Array;
  /** Per car: metres from the start of its link to its front bumper. */
  readonly position: Float64Array;
  /** Per car: m/s. */
  readonly speed: Float64Array;
  /** Per car: metres driven in the last step. */
  readonly moved: Float64Array;
  /** Per car: the link it came from; `NONE` on the first one. */
  readonly previousLink: Int32Array;
  /** Per car: the lane it came from; `NONE` on the first link. */
  readonly previousLane: Int32Array;
  /** Per car: when it got onto the road; NaN before that. */
  readonly enteredAt: Float64Array;
  /** Per car: when it left the city; NaN before that. */
  readonly arrivedAt: Float64Array;

  /** Turns from a wrong lane, by cars that found no gap in time. */
  lateTurns = 0;

  #links: readonly RoadLink[];
  // Per link.
  #length: Float64Array;
  #wantedSpeed: Float64Array;

  // Per lane.
  #lanes: LanePlan;
  /** Cars in a lane form a list from the first (nearest its end) to the last. */
  #first: Int32Array;
  #last: Int32Array;
  /** The car that drove off the end last: its rear may still be in the lane. */
  #lastOut: Int32Array;
  #lastOutOdometer: Float64Array;

  // Per car.
  #ahead: Int32Array;
  #behind: Int32Array;
  #odometer: Float64Array;
  #acceleration: Float64Array;
  /** Metres the car may move in this step without touching anything. */
  #room: Float64Array;
  /** Lanes to the right (or, negative, left) of its own where it was before
   * the last change; the change begins at an odometer and takes some metres. */
  #changeFrom: Int8Array;
  /** The lane of the last change, and the car of the old lane that it drove
   * around last. */
  #changeInto: Int32Array;
  #passedCar: Int32Array;
  #changeAt: Float64Array;
  #changeLength: Float64Array;
  /** Cars that are driving over: they still are in the way in the old lane. */
  #changing: number[] = [];
  /** Per car: one of another lane that it has to wait for, or `NONE`. */
  #heldBy: Int32Array;
  /** Steps at the end of a wrong lane; the lane it may turn from although it
   * is the wrong one, and the one it enters then. */
  #stuckSteps: Int32Array;
  #lateFrom: Int32Array;
  #lateTo: Int32Array;

  #junctions: JunctionControl;
  #signals: Signals;
  #laneChanges: LaneChanges;
  /** Per car: the plan of its route, by link or by lane. */
  #nextLinkOf: Int32Array[];
  #lanePlanOf: RouteLanes[];
  #nextLaneOf: Int32Array[];
  #startTime: number;
  #ticks = 0;
  #carry = 0;
  #nextDeparture = 0;
  #waiting: number[] = [];
  #crossing: number[] = [];

  /**
   * @param startTime - Seconds since midnight.
   * @param control - Who goes first at the junctions; without it, no junction
   *   has a light or a sign.
   */
  constructor(
    network: RoadNetwork,
    trees: readonly RouteTree[],
    trips: readonly Trip[],
    startTime = 0,
    { rules, signals }: TrafficControl = compileTrafficControl(network),
  ) {
    this.trips = trips;
    this.#startTime = startTime;
    this.#nextLinkOf = trips.map(({ route }) => trees[route].nextLink);

    const { links } = network;
    this.#links = links;
    this.#length = Float64Array.from(links, (link) =>
      worldPixelsToMeters(link.length),
    );
    this.#wantedSpeed = Float64Array.from(links, (link) => link.speedKmh / 3.6);
    this.#lanes = compileLanes(network);
    const routeLanes = trees.map((tree) =>
      planRouteLanes(network, this.#lanes, tree),
    );
    this.#lanePlanOf = trips.map(({ route }) => routeLanes[route]);
    this.#nextLaneOf = this.#lanePlanOf.map(({ nextLane }) => nextLane);
    const lanes = this.#lanes.linkOf.length;
    this.#first = new Int32Array(lanes).fill(NONE);
    this.#last = new Int32Array(lanes).fill(NONE);
    this.#lastOut = new Int32Array(lanes).fill(NONE);
    this.#lastOutOdometer = new Float64Array(lanes);

    const count = trips.length;
    this.state = new Uint8Array(count);
    this.link = Int32Array.from(trips, (trip) => trip.link);
    // A house at the very end of a street starts in front of the junction.
    this.position = Float64Array.from(trips, ({ link, position }) => {
      const setbacks = rules.movementsFrom[link].map(
        (movement) => movement?.setback ?? 0,
      );
      const line = this.#length[link] - Math.max(0, ...setbacks);
      return Math.min(position, line - LINE_MARGIN);
    });
    this.lane = Int32Array.from(trips, (_, car) => this.#laneAtHouse(car));
    this.speed = new Float64Array(count);
    this.moved = new Float64Array(count);
    this.previousLink = new Int32Array(count).fill(NONE);
    this.previousLane = new Int32Array(count).fill(NONE);
    this.enteredAt = new Float64Array(count).fill(NaN);
    this.arrivedAt = new Float64Array(count).fill(NaN);
    this.#ahead = new Int32Array(count).fill(NONE);
    this.#behind = new Int32Array(count).fill(NONE);
    this.#odometer = new Float64Array(count);
    this.#acceleration = new Float64Array(count);
    this.#room = new Float64Array(count);
    this.#changeFrom = new Int8Array(count);
    this.#changeInto = new Int32Array(count).fill(NONE);
    this.#passedCar = new Int32Array(count).fill(NONE);
    this.#heldBy = new Int32Array(count).fill(NONE);
    this.#changeAt = new Float64Array(count);
    this.#changeLength = new Float64Array(count).fill(1);
    this.#stuckSteps = new Int32Array(count);
    this.#lateFrom = new Int32Array(count).fill(NONE);
    this.#lateTo = new Int32Array(count).fill(NONE);
    this.#signals = new Signals(signals);
    const traffic = {
      carLength: CAR_LENGTH,
      linkLength: this.#length,
      firstLane: this.#lanes.firstLane,
      linkOf: this.#lanes.linkOf,
      link: this.link,
      lane: this.lane,
      position: this.position,
      speed: this.speed,
      ahead: this.#ahead,
      behind: this.#behind,
      first: this.#first,
      last: this.#last,
    };
    this.#junctions = new JunctionControl(
      {
        ...traffic,
        odometer: this.#odometer,
        heldBy: this.#heldBy,
        isDriving: (car) => this.state[car] === CarState.Driving,
        nextLink: (car, link) => this.#nextLink(car, link),
        nextLane: (car, lane) => this.#nextLane(car, lane),
      },
      rules,
      this.#signals,
      links.map((link) => link.nextLinks),
      network.nodes.length,
      TICK_SECONDS,
    );
    this.#laneChanges = new LaneChanges(
      {
        ...traffic,
        wantedSpeed: this.#wantedSpeed,
        isRing: Uint8Array.from(links, (link) => (link.roundabout ? 1 : 0)),
        reachOf: this.#lanePlanOf.map(({ reach }) => reach),
        lookAhead: (car, lane, leader, into) =>
          this.#lookAhead(car, lane, leader, into),
        isFreeBehind: (lane, rear) => this.#isFreeBefore(lane, rear),
        mayEnter: (car, lane) =>
          this.#lateFrom[car] === NONE &&
          this.laneShift(car, CAR_LENGTH) === 0 &&
          !this.#isBesideChange(lane, this.position[car], this.speed[car]) &&
          this.#junctions.letGoOfPasses(car),
        move: (car, lane) => this.#changeLane(car, lane),
      },
      TICK_SECONDS,
    );
  }

  /** Model time, in seconds since midnight. */
  get time(): number {
    return this.#startTime + this.#ticks * TICK_SECONDS;
  }

  /**
   * How much of the next step's time has passed, from 0 to 1. A picture that
   * shows every car `moved × (1 − stepProgress)` back moves smoothly.
   */
  get stepProgress(): number {
    return Math.min(1, Math.max(0, this.#carry / TICK_SECONDS));
  }

  /** Cars that the junction rules had locked in, and that were let go. */
  get freedCars(): number {
    return this.#junctions.freedCars;
  }

  /** What a light of the list given to `compileTrafficControl` shows. */
  colorOfLight(index: number): SignalColor {
    return this.#signals.colorOfLight(index);
  }

  /** How many cars are in each state, indexed by `CarState`. */
  countStates(): [number, number, number, number] {
    const counts: [number, number, number, number] = [0, 0, 0, 0];
    for (const state of this.state) counts[state]++;
    return counts;
  }

  /** The cars in a lane of a link (0 = leftmost), from the one nearest its
   * end; without `lane`, those of all lanes, one lane after the other. */
  carsOn(link: number, lane?: number): number[] {
    const { firstLane } = this.#lanes;
    if (lane === undefined) {
      const lanes = firstLane[link + 1] - firstLane[link];
      return Array.from({ length: lanes }, (_, i) =>
        this.carsOn(link, i),
      ).flat();
    }
    const cars: number[] = [];
    let car = this.#first[firstLane[link] + lane];
    for (; car !== NONE; car = this.#behind[car]) cars.push(car);
    return cars;
  }

  /** The car nearest the end of a lane, by lane id; `NONE` = an empty lane. */
  firstIn(lane: number): number {
    return this.#first[lane];
  }

  /** The car nearest the start of a lane. */
  lastIn(lane: number): number {
    return this.#last[lane];
  }

  /** The next car behind one in its lane. */
  carBehind(car: number): number {
    return this.#behind[car];
  }

  /**
   * How far beside the middle of its lane a car is, `behind` metres behind
   * its front bumper: in lane widths, positive = to the right. A car that
   * changes lanes counts as in the new lane at once, and drives over slowly.
   */
  laneShift(car: number, behind: number): number {
    const driven = this.#odometer[car] - this.#changeAt[car] - behind;
    const share = driven / this.#changeLength[car];
    if (share >= 1) return 0;
    const t = Math.max(0, share);
    return this.#changeFrom[car] * (1 - t * t * (3 - 2 * t));
  }

  /**
   * Lets model time pass, in whole steps; what is left over counts towards
   * the next call. The result does not depend on how time is cut into calls.
   * @param afterStep - For who watches the traffic: called after every step.
   */
  advance(seconds: number, afterStep?: () => void): void {
    this.#carry += seconds;
    // The tolerance keeps 5 × 0.04 s from falling a rounding error short.
    while (this.#carry >= TICK_SECONDS - 1e-9) {
      this.#carry -= TICK_SECONDS;
      this.step();
      afterStep?.();
    }
  }

  step(): void {
    this.#ticks++;
    this.#laneChanges.step();
    this.#junctions.step();
    this.#helpStuckCars();
    this.#decide();
    this.#move();
    this.#letCarsIn();
  }

  /** The link the car turns into after its own; `NONE` = out of the city. */
  nextLinkOf(car: number): number {
    return this.#nextLink(car, this.link[car]);
  }

  /** The lane the car enters next; `NONE` = its own does not lead there. */
  nextLaneOf(car: number): number {
    return this.#nextLane(car, this.lane[car]);
  }

  #nextLink(car: number, link: number): number {
    return this.#nextLinkOf[car][link];
  }

  #nextLane(car: number, lane: number): number {
    if (this.#lateFrom[car] === lane) return this.#lateTo[car];
    return this.#nextLaneOf[car][lane];
  }

  // ── Lanes ────────────────────────────────────────────

  /** The rightmost lane, unless it soon turns out to be the wrong one. */
  #laneAtHouse(car: number): number {
    const link = this.link[car];
    const { firstLane } = this.#lanes;
    const { reach } = this.#lanePlanOf[car];
    const toEnd = this.#length[link] - this.position[car];
    let best = firstLane[link + 1] - 1;
    for (let lane = best; lane >= firstLane[link]; lane--) {
      if (toEnd + reach[best] >= RIGHT_FOR_A_HOUSE) break;
      if (reach[lane] > reach[best]) best = lane;
    }
    return best;
  }

  #lookAhead(car: number, lane: number, leader: number, into: CarAhead): void {
    const { linkOf } = this.#lanes;
    const position = this.position[car];
    into.gap = Infinity;
    into.speed = 0;
    if (leader !== NONE) {
      into.gap = this.position[leader] - CAR_LENGTH - position;
      into.speed = this.speed[leader];
      return;
    }
    const rear = this.#rearOfLastOut(lane);
    if (rear < Infinity) {
      into.gap = rear - position;
      into.speed = this.speed[this.#lastOut[lane]];
      return;
    }
    let distance = this.#length[linkOf[lane]] - position;
    let next = this.#nextLane(car, lane);
    while (next !== NONE && distance < LOOK_AHEAD) {
      const last = this.#last[next];
      if (last !== NONE) {
        into.gap = distance + this.position[last] - CAR_LENGTH;
        into.speed = this.speed[last];
        return;
      }
      distance += this.#length[linkOf[next]];
      next = this.#nextLane(car, next);
    }
  }

  #changeLane(car: number, lane: number): void {
    const from = this.lane[car];
    const behind = this.#behind[car];
    const ahead = this.#ahead[car];
    if (ahead === NONE) this.#first[from] = behind;
    else this.#behind[ahead] = behind;
    if (behind === NONE) this.#last[from] = ahead;
    else this.#ahead[behind] = ahead;
    this.lane[car] = lane;
    this.#insert(car);

    this.#changeFrom[car] = from - lane;
    this.#changeInto[car] = lane;
    this.#passedCar[car] = NONE;
    this.#changeAt[car] = this.#odometer[car];
    const usual = Math.min(
      LONGEST_CHANGE,
      Math.max(USUAL_SHORTEST_CHANGE, this.speed[car] * CHANGE_SECONDS),
    );
    // Half of the way to the side has to be done at the car it drives around.
    const gap =
      ahead === NONE
        ? Infinity
        : this.position[ahead] - CAR_LENGTH - this.position[car];
    this.#changeLength[car] = Math.max(
      SHORTEST_CHANGE,
      Math.min(usual, gap * 2),
    );
    if (!this.#changing.includes(car)) this.#changing.push(car);
  }

  /**
   * Whether a car that still drives out of a lane is too near for one that
   * comes into it with `speed`: it must not catch up with the other, nor be
   * reached by it, until that one is gone.
   */
  #isBesideChange(lane: number, position: number, speed: number): boolean {
    return this.#changing.some((car) => {
      if (this.#changeInto[car] !== this.lane[car]) return false;
      if (this.lane[car] + this.#changeFrom[car] !== lane) return false;
      const lead = this.position[car] - position;
      const margin = CAR_LENGTH + STANDSTILL_GAP;
      if (lead >= 0) return lead < margin + speed;
      const catchingUp = Math.max(0, this.speed[car] - speed);
      return -lead < margin + catchingUp * CHANGE_SECONDS;
    });
  }

  /**
   * A car that found no gap before its lane ended may turn from there after a
   * while: `JunctionControl` lets it cut across the other lanes when no car is
   * in the way.
   */
  #helpStuckCars(): void {
    const { wrongLane } = this.#junctions;
    for (let car = 0; car < wrongLane.length; car++) {
      const lane = wrongLane[car];
      if (lane === NONE) {
        this.#stuckSteps[car] = 0;
        continue;
      }
      if (this.speed[car] > STANDING_SPEED) continue;
      if (++this.#stuckSteps[car] * TICK_SECONDS < LATE_TURN) continue;
      this.#stuckSteps[car] = 0;
      // It has been told already, and waits for its turn.
      if (this.#lateFrom[car] === lane) continue;
      this.#lateFrom[car] = lane;
      this.#lateTo[car] = this.#nearestGoodLane(car, lane);
      this.lateTurns++;
    }
  }

  /** The best lane after a wrong one, on the side that the car comes from. */
  #nearestGoodLane(car: number, wrong: number): number {
    const { firstLane, linkOf } = this.#lanes;
    const { nextLane, reach } = this.#lanePlanOf[car];
    const link = linkOf[wrong];
    const next = this.#nextLink(car, link);
    let isRightOfIt = false;
    for (let lane = firstLane[link]; lane < wrong; lane++) {
      if (nextLane[lane] !== NONE) isRightOfIt = true;
    }
    let best = firstLane[next];
    for (let lane = best + 1; lane < firstLane[next + 1]; lane++) {
      const isBetter = reach[lane] > reach[best];
      if (isBetter || (isRightOfIt && reach[lane] === reach[best])) best = lane;
    }
    return best;
  }

  /** Sets every car's acceleration and room from where all cars are now. */
  #decide(): void {
    this.#heldBy.fill(NONE);
    for (let lane = 0; lane < this.#first.length; lane++) {
      const link = this.#lanes.linkOf[lane];
      const wantedSpeed = this.#wantedSpeed[link];
      for (let car = this.#first[lane]; car !== NONE; car = this.#behind[car]) {
        const leader = this.#ahead[car];
        if (leader === NONE) {
          this.#decideFirst(car, link, lane);
        } else {
          const gap = this.position[leader] - CAR_LENGTH - this.position[car];
          this.#room[car] = gap;
          this.#acceleration[car] = followingAcceleration(
            this.speed[car],
            wantedSpeed,
            gap,
            this.speed[leader],
          );
        }
        this.#obeyJunctions(car, link);
        this.#letIn(car, link);
      }
    }
    this.#waitForChanges();
  }

  /** The first car in a lane looks past its end, along its own route. */
  #decideFirst(car: number, link: number, lane: number): void {
    const speed = this.speed[car];
    const toEnd = this.#length[link] - this.position[car];
    const horizon = brakingDistance(speed) + speed * 2 + JUNCTION_MARGIN;
    const { linkOf } = this.#lanes;
    const wantedSpeed = this.#wantedSpeed[link];
    let approach = Infinity;
    let gap = Infinity;
    let leaderSpeed = 0;
    let distance = toEnd;
    for (
      let next = this.#nextLane(car, lane);
      next !== NONE && distance < horizon;
      next = this.#nextLane(car, next)
    ) {
      const nextLink = linkOf[next];
      // Slow down in time for a slower road.
      approach = Math.min(
        approach,
        approachAcceleration(speed, this.#wantedSpeed[nextLink], distance),
      );
      const leader = this.#last[next];
      if (leader !== NONE) {
        gap = distance + this.position[leader] - CAR_LENGTH;
        leaderSpeed = this.speed[leader];
        break;
      }
      distance += this.#length[nextLink];
    }
    this.#room[car] = Math.max(gap, toEnd - LINE_MARGIN);
    this.#acceleration[car] = Math.min(
      approach,
      followingAcceleration(speed, wantedSpeed, gap, leaderSpeed),
    );

    // The car that just left, perhaps for another road, may not be clear yet.
    const rear = this.#rearOfLastOut(lane);
    if (rear === Infinity) return;
    const gapToRear = rear - this.position[car];
    this.#room[car] = Math.min(this.#room[car], gapToRear);
    this.#acceleration[car] = Math.min(
      this.#acceleration[car],
      followingAcceleration(
        speed,
        wantedSpeed,
        gapToRear,
        this.speed[this.#lastOut[lane]],
      ),
    );
  }

  /**
   * Where in a lane the rear of the car that drove off last still is;
   * `Infinity` once it is clear.
   */
  #rearOfLastOut(lane: number): number {
    const out = this.#lastOut[lane];
    if (out === NONE || this.state[out] !== CarState.Driving) return Infinity;
    const gone = this.#odometer[out] - this.#lastOutOdometer[lane];
    return gone < CAR_LENGTH
      ? this.#length[this.#lanes.linkOf[lane]] + gone - CAR_LENGTH
      : Infinity;
  }

  /** Obeys the junctions: a line to stop at, or a car to merge behind. */
  #obeyJunctions(car: number, link: number): void {
    const { stopIn, mergeAfter, mergeGap } = this.#junctions;
    const speed = this.speed[car];
    const wantedSpeed = this.#wantedSpeed[link];
    if (stopIn[car] < Infinity) {
      this.#keepBehind(
        car,
        stopIn[car] - LINE_MARGIN,
        // Up to the line itself, not a car's distance before it.
        followingAcceleration(speed, wantedSpeed, stopIn[car] + 1, 0),
      );
    }
    const before = mergeAfter[car];
    if (before !== NONE) {
      this.#keepBehind(
        car,
        mergeGap[car],
        followingAcceleration(
          speed,
          wantedSpeed,
          mergeGap[car],
          this.speed[before],
        ),
      );
    }
  }

  /** Leaves room for a car that wants to come into the lane. */
  #letIn(car: number, link: number): void {
    const coming = this.#laneChanges.letsIn[car];
    if (coming === NONE) return;
    // Without a gap it may turn from its own lane: that needs the junction.
    if (this.speed[coming] < STANDING_SPEED) this.#heldBy[car] = coming;
    const gap = this.position[coming] - CAR_LENGTH - this.position[car];
    this.#acceleration[car] = Math.min(
      this.#acceleration[car],
      politely(this.#accelerationBehind(car, coming, gap, link)),
    );
  }

  /** Keeps the cars of the old lane behind one that still drives over. */
  #waitForChanges(): void {
    let kept = 0;
    for (const car of this.#changing) {
      const link = this.link[car];
      const from = this.lane[car] + this.#changeFrom[car];
      // On the next road it is in nobody's way.
      const isOver =
        this.state[car] !== CarState.Driving ||
        this.lane[car] !== this.#changeInto[car] ||
        this.laneShift(car, CAR_LENGTH) === 0;
      if (isOver) continue;
      this.#changing[kept++] = car;
      let follower = this.#first[from];
      while (
        follower !== NONE &&
        this.position[follower] >= this.position[car]
      ) {
        follower = this.#behind[follower];
      }
      if (follower === NONE) {
        this.#warnThoseBefore(from, car);
        continue;
      }
      const gap = this.position[car] - CAR_LENGTH - this.position[follower];
      // Nobody comes beside it from behind: it is driving around that car,
      // which need not brake for it.
      if (gap < 0) this.#passedCar[car] = follower;
      if (follower === this.#passedCar[car]) continue;
      this.#heldBy[follower] = car;
      this.#keepBehind(
        follower,
        gap,
        this.#accelerationBehind(follower, car, gap, link),
      );
    }
    this.#changing.length = kept;
  }

  /** The same for the first cars on the roads before the old lane. */
  #warnThoseBefore(lane: number, car: number): void {
    const { firstLane, linkOf } = this.#lanes;
    const rear = this.position[car] - CAR_LENGTH;
    for (const link of this.#links[linkOf[lane]].previousLinks) {
      for (let from = firstLane[link]; from < firstLane[link + 1]; from++) {
        const first = this.#first[from];
        if (first === NONE || this.#nextLane(first, from) !== lane) continue;
        const gap = this.#length[link] - this.position[first] + rear;
        this.#keepBehind(
          first,
          Math.max(0, gap),
          this.#accelerationBehind(first, car, gap, link),
        );
      }
    }
  }

  #accelerationBehind(
    car: number,
    leader: number,
    gap: number,
    link: number,
  ): number {
    return followingAcceleration(
      this.speed[car],
      this.#wantedSpeed[link],
      gap,
      this.speed[leader],
    );
  }

  #keepBehind(car: number, room: number, acceleration: number): void {
    this.#room[car] = Math.min(this.#room[car], room);
    this.#acceleration[car] = Math.min(this.#acceleration[car], acceleration);
  }

  #move(): void {
    for (let lane = 0; lane < this.#first.length; lane++) {
      const length = this.#length[this.#lanes.linkOf[lane]];
      let car = this.#first[lane];
      while (car !== NONE) {
        const behind = this.#behind[car];
        const speed = this.speed[car];
        let newSpeed = Math.max(
          0,
          speed + this.#acceleration[car] * TICK_SECONDS,
        );
        let moved = ((speed + newSpeed) / 2) * TICK_SECONDS;
        // The formula keeps its distance by itself; this is the guarantee.
        const room = Math.max(0, this.#room[car]);
        if (moved > room) {
          moved = room;
          newSpeed = Math.min(newSpeed, room / TICK_SECONDS);
        }
        this.speed[car] = newSpeed;
        this.moved[car] = moved;
        this.position[car] += moved;
        this.#odometer[car] += moved;
        if (this.position[car] >= length) this.#leaveLink(car, lane);
        car = behind;
      }
    }
    // Entered only now, so no car was looked at twice or in a mixed state.
    for (const car of this.#crossing) this.#insert(car);
    this.#crossing.length = 0;
  }

  /** Only the first car of a lane can get here: the others have less room. */
  #leaveLink(car: number, lane: number): void {
    const behind = this.#behind[car];
    this.#first[lane] = behind;
    if (behind === NONE) this.#last[lane] = NONE;
    else this.#ahead[behind] = NONE;
    this.#behind[car] = NONE;

    const link = this.link[car];
    const over = this.position[car] - this.#length[link];
    const nextLane = this.nextLaneOf(car);
    if (nextLane === NONE) {
      this.state[car] = CarState.Arrived;
      this.arrivedAt[car] = this.time;
      return;
    }
    const next = this.#lanes.linkOf[nextLane];
    this.#lastOut[lane] = car;
    this.#lastOutOdometer[lane] = this.#odometer[car] - over;
    if (this.#lateFrom[car] === lane) this.#lateFrom[car] = NONE;
    this.previousLink[car] = link;
    this.previousLane[car] = lane;
    this.link[car] = next;
    this.lane[car] = nextLane;
    // One node per step, so that no junction is jumped over.
    this.position[car] = Math.min(over, this.#length[next] - LINE_MARGIN);
    this.#crossing.push(car);
  }

  /** Puts a car into the list of its lane, by its position. */
  #insert(car: number): void {
    const lane = this.lane[car];
    let behind: number = NONE;
    let ahead = this.#last[lane];
    while (ahead !== NONE && this.position[ahead] < this.position[car]) {
      behind = ahead;
      ahead = this.#ahead[ahead];
    }
    this.#ahead[car] = ahead;
    this.#behind[car] = behind;
    if (ahead === NONE) this.#first[lane] = car;
    else this.#behind[ahead] = car;
    if (behind === NONE) this.#last[lane] = car;
    else this.#ahead[behind] = car;
  }

  /** Lets cars out of their houses wherever the street has a gap for them. */
  #letCarsIn(): void {
    while (
      this.#nextDeparture < this.trips.length &&
      this.trips[this.#nextDeparture].departAt <= this.time
    ) {
      this.state[this.#nextDeparture] = CarState.Waiting;
      this.#waiting.push(this.#nextDeparture++);
    }
    let kept = 0;
    for (const car of this.#waiting) {
      if (this.#hasGapAtHouse(car)) {
        this.state[car] = CarState.Driving;
        this.enteredAt[car] = this.time;
        this.#insert(car);
      } else {
        this.#waiting[kept++] = car;
      }
    }
    this.#waiting.length = kept;
  }

  /**
   * A car that turns left at once also needs a gap in the lanes between.
   */
  #hasGapAtHouse(car: number): boolean {
    const { firstLane } = this.#lanes;
    const link = this.link[car];
    const position = this.position[car];
    for (let lane = this.lane[car]; lane < firstLane[link + 1]; lane++) {
      if (this.#isBesideChange(lane, position, 0)) return false;
      if (!this.#hasGapAt(lane, position)) return false;
    }
    return true;
  }

  #hasGapAt(lane: number, position: number): boolean {
    const rear = position - CAR_LENGTH;
    let ahead: number = NONE;
    let behind = this.#first[lane];
    while (behind !== NONE && this.position[behind] >= position) {
      ahead = behind;
      behind = this.#behind[behind];
    }
    const rearAhead =
      ahead === NONE
        ? this.#rearOfLastOut(lane)
        : this.position[ahead] - CAR_LENGTH;
    if (rearAhead - position < STANDSTILL_GAP) return false;
    if (behind !== NONE) return this.#canStopBefore(behind, rear);
    // Nobody behind on this street: look at who is about to turn into it.
    return this.#isFreeBefore(lane, rear);
  }

  /** Whether all who are about to enter a lane can stop before `rear`. */
  #isFreeBefore(lane: number, rear: number): boolean {
    const { firstLane, linkOf } = this.#lanes;
    return this.#links[linkOf[lane]].previousLinks.every((previous) => {
      for (
        let from = firstLane[previous];
        from < firstLane[previous + 1];
        from++
      ) {
        const first = this.#first[from];
        if (
          first !== NONE &&
          this.#nextLane(first, from) === lane &&
          !this.#canStopBefore(first, this.#length[previous] + rear)
        ) {
          return false;
        }
      }
      return true;
    });
  }

  /** Whether a car can stop behind `rear`, a place on its own link's scale. */
  #canStopBefore(car: number, rear: number): boolean {
    return (
      rear - this.position[car] >=
      STANDSTILL_GAP + brakingDistance(this.speed[car])
    );
  }
}
