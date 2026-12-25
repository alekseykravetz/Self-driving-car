import {
  COMFORTABLE_BRAKING,
  brakingDistance,
  followingAcceleration,
  STANDSTILL_GAP,
} from './carFollowing.js';
import { FAR_ENOUGH } from './lanePlan.js';

/** What a driver who thinks about changing lanes sees. Lengths in metres. */
export interface LaneTraffic {
  readonly carLength: number;
  readonly linkLength: Float64Array;
  /** Per link: the speed on an empty road (m/s), and whether it is a ring. */
  readonly wantedSpeed: Float64Array;
  readonly isRing: Uint8Array;
  readonly firstLane: Int32Array;
  readonly linkOf: Int32Array;
  readonly lane: Int32Array;
  readonly position: Float64Array;
  readonly speed: Float64Array;
  readonly ahead: Int32Array;
  readonly behind: Int32Array;
  readonly first: Int32Array;
  /** Per car, per lane: how far its end leads the car (`RouteLanes.reach`). */
  readonly reachOf: readonly Float64Array[];
  /** Measures the way to the car ahead: `leader`, or without one the first car
   * on the roads after `lane`. */
  readonly lookAhead: (
    car: number,
    lane: number,
    leader: number,
    into: CarAhead,
  ) => void;
  /** Whether the cars on the roads before `lane` can stop before `rear`. */
  readonly isFreeBehind: (lane: number, rear: number) => boolean;
  /** Whether the car is free to go, and no car is still driving out of that
   * lane beside it. */
  readonly mayEnter: (car: number, lane: number) => boolean;
  readonly move: (car: number, lane: number) => void;
}

/** The car ahead: metres to its rear (`Infinity` = none), and its speed. */
export interface CarAhead {
  gap: number;
  speed: number;
}

const NONE = -1;
/** A wrong lane is left from this far (m) before it ends, per lane to cross. */
const PLAN_AHEAD = 100;
/** From here on (m) the others are asked for a gap. */
const ASK_FOR_GAP = 60;
/** Overtaking pays only when the new lane is good for this long (m). */
const WORTH_OVERTAKING = 250;
/** Nobody overtakes this close (m) to either end of a road: right behind a
 * junction the place may be promised to a car that crosses it. */
const NEAR_END = 15;
/** Seconds between two changes of one car that are only for speed. */
const CALM = 6;
/** A change has to be worth this much acceleration (m/s²). */
const GAIN_TO_LEFT = 0.4;
const GAIN_TO_RIGHT = 0.2;
/** How hard others, or the car itself, may have to brake for it (m/s²). */
const POLITE_BRAKING = 1.5;
const URGENT_BRAKING = 3;
/** Smallest gap before and behind a car that squeezes in: m, and s. */
const SMALLEST_GAP = 1;
const SMALLEST_GAP_SECONDS = 0.4;
/** A driver thinks about the lanes once in this many steps; in every step
 * after it found that it has to change. */
const THINKING_STEPS = 5;

/**
 * When cars change lanes. A car has to when its lane ends or does not lead
 * where it is going; it wants to when the next lane is faster. Near the end
 * of a wrong lane the car behind the gap lets one in, so two lanes that
 * become one take turns.
 */
export class LaneChanges {
  /** Per car: the car it lets in, or -1. */
  readonly letsIn: Int32Array;

  #traffic: LaneTraffic;
  /** Links with more than one lane. */
  #wideLinks: number[] = [];
  /** Per car: whom it let in last, and into which lane: once per lane. */
  #hasLetIn: Int32Array;
  #hasLetInto: Int32Array;
  #changedAt: Float64Array;
  /** Per car: whether it is looking for a gap in the lane it needs. */
  #isSearching: Uint8Array;
  #tickSeconds: number;
  #stepCount = 0;
  #helpers: number[] = [];
  #ahead: CarAhead = { gap: Infinity, speed: 0 };
  /** The last cars ahead of the one that thinks, in the lanes beside it. The
   * cars of a lane think from the front to the back, so these only go back. */
  #leftLeader = NONE;
  #rightLeader = NONE;

  constructor(traffic: LaneTraffic, tickSeconds: number) {
    this.#traffic = traffic;
    this.#tickSeconds = tickSeconds;
    const cars = traffic.lane.length;
    this.letsIn = new Int32Array(cars).fill(NONE);
    this.#hasLetIn = new Int32Array(cars).fill(NONE);
    this.#hasLetInto = new Int32Array(cars).fill(NONE);
    this.#changedAt = new Float64Array(cars).fill(-Infinity);
    this.#isSearching = new Uint8Array(cars);
    const { firstLane } = traffic;
    for (let link = 0; link < firstLane.length - 1; link++) {
      if (firstLane[link + 1] - firstLane[link] > 1) this.#wideLinks.push(link);
    }
  }

  step(): void {
    this.#stepCount++;
    for (const car of this.#helpers) this.letsIn[car] = NONE;
    this.#helpers.length = 0;
    const { firstLane, first, behind } = this.#traffic;
    for (const link of this.#wideLinks) {
      for (let lane = firstLane[link]; lane < firstLane[link + 1]; lane++) {
        this.#leftLeader = NONE;
        this.#rightLeader = NONE;
        let car = first[lane];
        while (car !== NONE) {
          const next = behind[car];
          const isItsTurn =
            this.#isSearching[car] === 1 ||
            (this.#stepCount + car) % THINKING_STEPS === 0;
          // One that just came over from the left has had it already.
          if (isItsTurn && this.#changedAt[car] !== this.#stepCount) {
            this.#passCars(car, link, lane);
            this.#think(car, link, lane);
          }
          car = next;
        }
      }
    }
  }

  #passCars(car: number, link: number, lane: number): void {
    const { firstLane } = this.#traffic;
    if (lane > firstLane[link]) {
      this.#leftLeader = this.#lastAhead(lane - 1, car, this.#leftLeader);
    }
    if (lane + 1 < firstLane[link + 1]) {
      this.#rightLeader = this.#lastAhead(lane + 1, car, this.#rightLeader);
    }
  }

  /** The last car of a lane that is not behind `car`, from `leader` on. */
  #lastAhead(lane: number, car: number, leader: number): number {
    const { position } = this.#traffic;
    let last = leader;
    let next = this.#followerOf(lane, last);
    while (next !== NONE && position[next] >= position[car]) {
      last = next;
      next = this.#followerOf(lane, last);
    }
    return last;
  }

  /** The car behind `leader`; without a leader, the first one of the lane. */
  #followerOf(lane: number, leader: number): number {
    const { first, behind } = this.#traffic;
    return leader === NONE ? first[lane] : behind[leader];
  }

  #leaderIn(car: number, lane: number): number {
    const own = this.#traffic.lane[car];
    if (lane === own) return this.#traffic.ahead[car];
    return lane < own ? this.#leftLeader : this.#rightLeader;
  }

  #think(car: number, link: number, lane: number): void {
    const { position, linkLength, carLength, isRing } = this.#traffic;
    this.#isSearching[car] = 0;
    // Its rear is still on the road before.
    if (position[car] < carLength) return;
    const reach = this.#traffic.reachOf[car];
    const toEnd = linkLength[link] - position[car];
    const better = this.#betterLane(link, lane, reach);
    if (better !== NONE) {
      const lanesToCross = Math.abs(better - lane);
      const left = toEnd + reach[lane];
      if (left < PLAN_AHEAD * lanesToCross) {
        const target = lane + Math.sign(better - lane);
        if (this.#tryToMove(car, target, URGENT_BRAKING)) return;
        this.#isSearching[car] = 1;
        if (left < ASK_FOR_GAP * lanesToCross) this.#askForGap(car, target);
        return;
      }
    }
    if (isRing[link] === 1) return;
    if (Math.min(toEnd, position[car]) < NEAR_END) return;
    const calmSteps = CALM / this.#tickSeconds;
    if (this.#stepCount - this.#changedAt[car] < calmSteps) return;
    this.#overtake(car, link, lane, toEnd, reach);
  }

  /** The nearest of the lanes that stay right for longest; -1 = this one. */
  #betterLane(link: number, lane: number, reach: Float64Array): number {
    const { firstLane } = this.#traffic;
    let best = lane;
    for (let other = firstLane[link]; other < firstLane[link + 1]; other++) {
      const isFurther = reach[other] > reach[best];
      const isNearer =
        reach[other] === reach[best] &&
        Math.abs(other - lane) < Math.abs(best - lane);
      if (isFurther || isNearer) best = other;
    }
    return best === lane ? NONE : best;
  }

  #overtake(
    car: number,
    link: number,
    lane: number,
    toEnd: number,
    reach: Float64Array,
  ): void {
    const { firstLane } = this.#traffic;
    const now = this.#accelerationIn(car, link, lane);
    let best = NONE;
    let bestGain = 0;
    for (const other of [lane - 1, lane + 1]) {
      if (other < firstLane[link] || other >= firstLane[link + 1]) continue;
      const isGoodForLong =
        reach[other] >= Math.min(reach[lane], FAR_ENOUGH) ||
        toEnd + reach[other] > WORTH_OVERTAKING;
      if (!isGoodForLong) continue;
      const cost = other < lane ? GAIN_TO_LEFT : GAIN_TO_RIGHT;
      const gain = this.#accelerationIn(car, link, other) - now - cost;
      if (gain > bestGain) {
        best = other;
        bestGain = gain;
      }
    }
    if (best !== NONE) this.#tryToMove(car, best, POLITE_BRAKING);
  }

  #accelerationIn(car: number, link: number, lane: number): number {
    const { speed, wantedSpeed, lookAhead } = this.#traffic;
    const ahead = this.#ahead;
    lookAhead(car, lane, this.#leaderIn(car, lane), ahead);
    return followingAcceleration(
      speed[car],
      wantedSpeed[link],
      ahead.gap,
      ahead.speed,
    );
  }

  #tryToMove(car: number, lane: number, braking: number): boolean {
    const { linkOf, position, speed, carLength } = this.#traffic;
    const { wantedSpeed, isFreeBehind, mayEnter, move } = this.#traffic;
    const link = linkOf[lane];
    const mine = this.#accelerationIn(car, link, lane);
    if (this.#ahead.gap < smallestGap(speed[car]) || mine < -braking) {
      return false;
    }
    const rear = position[car] - carLength;
    const follower = this.#followerOf(lane, this.#leaderIn(car, lane));
    if (follower === NONE) {
      if (!isFreeBehind(lane, rear)) return false;
    } else {
      const gap = rear - position[follower];
      if (gap < smallestGap(speed[follower])) return false;
      const theirs = followingAcceleration(
        speed[follower],
        wantedSpeed[link],
        gap,
        speed[car],
      );
      if (theirs < -braking) return false;
    }
    if (!mayEnter(car, lane)) return false;
    move(car, lane);
    this.#changedAt[car] = this.#stepCount;
    return true;
  }

  /** The first car that can still stay behind this one lets it in. */
  #askForGap(car: number, lane: number): void {
    const { position, speed, carLength } = this.#traffic;
    const rear = position[car] - carLength;
    let helper = this.#followerOf(lane, this.#leaderIn(car, lane));
    while (helper !== NONE && position[helper] > rear - SMALLEST_GAP) {
      helper = this.#traffic.behind[helper];
    }
    if (helper === NONE) return;
    // Another car has asked it already, further ahead.
    if (this.letsIn[helper] !== NONE) return;
    const isNew = this.#hasLetIn[helper] !== car;
    if (isNew && this.#hasLetInto[helper] === lane) return;
    const room = rear - position[helper] - STANDSTILL_GAP;
    if (room + 1 < brakingDistance(speed[helper], speed[car])) return;
    this.letsIn[helper] = car;
    this.#helpers.push(helper);
    this.#hasLetIn[helper] = car;
    this.#hasLetInto[helper] = lane;
  }
}

const smallestGap = (speed: number): number =>
  SMALLEST_GAP + speed * SMALLEST_GAP_SECONDS;

/** Nobody brakes hard to be polite. */
export const politely = (acceleration: number): number =>
  Math.max(-COMFORTABLE_BRAKING, acceleration);
