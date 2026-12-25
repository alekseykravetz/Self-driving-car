import { worldPixelsToMeters } from '../../math/worldUnits.js';
import {
  approachAcceleration,
  brakingDistance,
  followingAcceleration,
  STANDSTILL_GAP,
} from './carFollowing.js';
import type { Trip } from './demand.js';
import type { RoadLink, RoadNetwork } from './roadNetwork.js';
import type { RouteTree } from './routing.js';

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
/** Junctions are watched from this much (m) before braking has to start. */
const JUNCTION_MARGIN = 10;
/** "No link", in `previousLink` and `nextLinkOf`. */
export const NONE = -1;

/**
 * Moves the cars of the traffic flow. Every car drives its trip's route,
 * keeps its distance to the car ahead and has no other decision to make.
 *
 * One lane per direction. Junctions have no rules yet: roads that lead into
 * the same link take turns by distance ("zipper"), and crossing streams do
 * not see each other.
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
  /** Per car: metres from the start of its link to its front bumper. */
  readonly position: Float64Array;
  /** Per car: m/s. */
  readonly speed: Float64Array;
  /** Per car: metres driven in the last step. */
  readonly moved: Float64Array;
  /** Per car: the link it came from; `NONE` on the first one. */
  readonly previousLink: Int32Array;
  /** Per car: when it got onto the road; NaN before that. */
  readonly enteredAt: Float64Array;
  /** Per car: when it left the city; NaN before that. */
  readonly arrivedAt: Float64Array;

  #links: readonly RoadLink[];
  // Per link.
  #length: Float64Array;
  #wantedSpeed: Float64Array;
  /** Distance before the end from which merging cars line up; 0 = never. */
  #mergeZone: Float64Array;
  /** Cars on a link form a list from the first (nearest its end) to the last. */
  #first: Int32Array;
  #last: Int32Array;
  /** The car that drove off the end last: its rear may still be on the link. */
  #lastOut: Int32Array;
  #lastOutOdometer: Float64Array;

  // Per car.
  #ahead: Int32Array;
  #behind: Int32Array;
  #odometer: Float64Array;
  #acceleration: Float64Array;
  /** Metres the car may move in this step without touching anything. */
  #room: Float64Array;
  /** The car to let into the next link first. */
  #mergeAfter: Int32Array;

  // Merging queues of one step: cars by distance to the shared link.
  #queueFirst: Int32Array;
  #queueNext: Int32Array;
  #queuedLinks: number[] = [];

  #nextLinkByRoute: Int32Array[];
  #startTime: number;
  #ticks = 0;
  #carry = 0;
  #nextDeparture = 0;
  #waiting: number[] = [];
  #crossing: number[] = [];

  /** @param startTime - Seconds since midnight. */
  constructor(
    network: RoadNetwork,
    trees: readonly RouteTree[],
    trips: readonly Trip[],
    startTime = 0,
  ) {
    this.trips = trips;
    this.#startTime = startTime;
    this.#nextLinkByRoute = trees.map((tree) => tree.nextLink);

    const { links } = network;
    this.#links = links;
    this.#length = Float64Array.from(links, (link) =>
      worldPixelsToMeters(link.length),
    );
    this.#wantedSpeed = Float64Array.from(links, (link) => link.speedKmh / 3.6);
    this.#mergeZone = Float64Array.from(links, (link) =>
      link.nextLinks.some((next) => links[next].previousLinks.length > 1)
        ? brakingDistance(link.speedKmh / 3.6) + JUNCTION_MARGIN
        : 0,
    );
    this.#first = new Int32Array(links.length).fill(NONE);
    this.#last = new Int32Array(links.length).fill(NONE);
    this.#lastOut = new Int32Array(links.length).fill(NONE);
    this.#lastOutOdometer = new Float64Array(links.length);
    this.#queueFirst = new Int32Array(links.length).fill(NONE);

    const count = trips.length;
    this.state = new Uint8Array(count);
    this.link = Int32Array.from(trips, (trip) => trip.link);
    // A house at the very end of a street starts just before the junction.
    this.position = Float64Array.from(trips, (trip) =>
      Math.min(trip.position, this.#length[trip.link] - LINE_MARGIN),
    );
    this.speed = new Float64Array(count);
    this.moved = new Float64Array(count);
    this.previousLink = new Int32Array(count).fill(NONE);
    this.enteredAt = new Float64Array(count).fill(NaN);
    this.arrivedAt = new Float64Array(count).fill(NaN);
    this.#ahead = new Int32Array(count).fill(NONE);
    this.#behind = new Int32Array(count).fill(NONE);
    this.#odometer = new Float64Array(count);
    this.#acceleration = new Float64Array(count);
    this.#room = new Float64Array(count);
    this.#mergeAfter = new Int32Array(count).fill(NONE);
    this.#queueNext = new Int32Array(count).fill(NONE);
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

  /** How many cars are in each state, indexed by `CarState`. */
  countStates(): [number, number, number, number] {
    const counts: [number, number, number, number] = [0, 0, 0, 0];
    for (const state of this.state) counts[state]++;
    return counts;
  }

  /** The cars on a link, from the one nearest its end. */
  carsOn(link: number): number[] {
    const cars: number[] = [];
    for (let car = this.#first[link]; car !== NONE; car = this.#behind[car]) {
      cars.push(car);
    }
    return cars;
  }

  /**
   * Lets model time pass, in whole steps; what is left over counts towards
   * the next call. The result does not depend on how time is cut into calls.
   */
  advance(seconds: number): void {
    this.#carry += seconds;
    // The tolerance keeps 5 × 0.04 s from falling a rounding error short.
    while (this.#carry >= TICK_SECONDS - 1e-9) {
      this.#carry -= TICK_SECONDS;
      this.step();
    }
  }

  step(): void {
    this.#ticks++;
    this.#queueMerges();
    this.#decide();
    this.#move();
    this.#letCarsIn();
  }

  /** The link the car turns into after its own; `NONE` = out of the city. */
  nextLinkOf(car: number): number {
    return this.#nextLinkByRoute[this.trips[car].route][this.link[car]];
  }

  /**
   * Lines up, for every link that several roads lead into, the cars about to
   * enter it: the nearest goes first. A car behind one that turns elsewhere
   * is not in line yet, or both roads could wait for each other.
   */
  #queueMerges(): void {
    for (let link = 0; link < this.#first.length; link++) {
      const zone = this.#mergeZone[link];
      if (zone === 0) continue;
      let car = this.#first[link];
      if (car === NONE) continue;
      const target = this.nextLinkOf(car);
      if (target === NONE) continue;
      while (
        car !== NONE &&
        this.#length[link] - this.position[car] < zone &&
        this.nextLinkOf(car) === target
      ) {
        this.#enqueue(target, car);
        car = this.#behind[car];
      }
    }
    for (const target of this.#queuedLinks) {
      let previous = this.#queueFirst[target];
      this.#queueFirst[target] = NONE;
      while (previous !== NONE) {
        const car = this.#queueNext[previous];
        // On the same road it is simply the car ahead.
        if (car !== NONE && this.link[car] !== this.link[previous]) {
          this.#mergeAfter[car] = previous;
        }
        previous = car;
      }
    }
    this.#queuedLinks.length = 0;
  }

  #enqueue(target: number, car: number): void {
    const distance = this.#distanceToEnd(car);
    let previous = NONE;
    let next = this.#queueFirst[target];
    if (next === NONE) this.#queuedLinks.push(target);
    while (next !== NONE && this.#distanceToEnd(next) <= distance) {
      previous = next;
      next = this.#queueNext[next];
    }
    this.#queueNext[car] = next;
    if (previous === NONE) this.#queueFirst[target] = car;
    else this.#queueNext[previous] = car;
  }

  #distanceToEnd(car: number): number {
    return this.#length[this.link[car]] - this.position[car];
  }

  /** Sets every car's acceleration and room from where all cars are now. */
  #decide(): void {
    for (let link = 0; link < this.#first.length; link++) {
      const wantedSpeed = this.#wantedSpeed[link];
      for (let car = this.#first[link]; car !== NONE; car = this.#behind[car]) {
        const leader = this.#ahead[car];
        if (leader === NONE) {
          this.#decideFirst(car, link);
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
        if (this.#mergeAfter[car] !== NONE) this.#decideMerge(car, link);
      }
    }
  }

  /** The first car on a link looks past its end, along its own route. */
  #decideFirst(car: number, link: number): void {
    const speed = this.speed[car];
    const toEnd = this.#length[link] - this.position[car];
    const horizon = brakingDistance(speed) + speed * 2 + JUNCTION_MARGIN;
    const nextLink = this.#nextLinkByRoute[this.trips[car].route];
    const wantedSpeed = this.#wantedSpeed[link];
    let approach = Infinity;
    let gap = Infinity;
    let leaderSpeed = 0;
    let distance = toEnd;
    for (
      let next = nextLink[link];
      next !== NONE && distance < horizon;
      next = nextLink[next]
    ) {
      // Slow down in time for a slower road.
      approach = Math.min(
        approach,
        approachAcceleration(speed, this.#wantedSpeed[next], distance),
      );
      const leader = this.#last[next];
      if (leader !== NONE) {
        gap = distance + this.position[leader] - CAR_LENGTH;
        leaderSpeed = this.speed[leader];
        break;
      }
      distance += this.#length[next];
    }
    this.#room[car] = Math.max(gap, toEnd - LINE_MARGIN);
    this.#acceleration[car] = Math.min(
      approach,
      followingAcceleration(speed, wantedSpeed, gap, leaderSpeed),
    );

    // The car that just left, perhaps for another road, may not be clear yet.
    const rear = this.#rearOfLastOut(link);
    if (rear === Infinity) return;
    const gapToRear = rear - this.position[car];
    this.#room[car] = Math.min(this.#room[car], gapToRear);
    this.#acceleration[car] = Math.min(
      this.#acceleration[car],
      followingAcceleration(
        speed,
        wantedSpeed,
        gapToRear,
        this.speed[this.#lastOut[link]],
      ),
    );
  }

  /**
   * Where on a link the rear of the car that drove off last still is;
   * `Infinity` once it is clear.
   */
  #rearOfLastOut(link: number): number {
    const out = this.#lastOut[link];
    if (out === NONE || this.state[out] !== CarState.Driving) return Infinity;
    const gone = this.#odometer[out] - this.#lastOutOdometer[link];
    return gone < CAR_LENGTH
      ? this.#length[link] + gone - CAR_LENGTH
      : Infinity;
  }

  /** Keeps a car behind the one that enters the next link before it. */
  #decideMerge(car: number, link: number): void {
    const before = this.#mergeAfter[car];
    this.#mergeAfter[car] = NONE;
    const toEnd = this.#length[link] - this.position[car];
    const gap = toEnd - this.#distanceToEnd(before) - CAR_LENGTH;
    // Side by side there is no gap to keep: brake for the end of the road.
    const isBeside = gap < STANDSTILL_GAP;
    this.#room[car] = Math.min(
      this.#room[car],
      Math.max(gap, toEnd - LINE_MARGIN),
    );
    this.#acceleration[car] = Math.min(
      this.#acceleration[car],
      followingAcceleration(
        this.speed[car],
        this.#wantedSpeed[link],
        isBeside ? toEnd : gap,
        isBeside ? 0 : this.speed[before],
      ),
    );
  }

  #move(): void {
    for (let link = 0; link < this.#first.length; link++) {
      const length = this.#length[link];
      let car = this.#first[link];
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
        if (this.position[car] >= length) this.#leaveLink(car, link);
        car = behind;
      }
    }
    // Entered only now, so no car was looked at twice or in a mixed state.
    for (const car of this.#crossing) this.#insert(car);
    this.#crossing.length = 0;
  }

  /** Only the first car of a link can get here: the others have less room. */
  #leaveLink(car: number, link: number): void {
    const behind = this.#behind[car];
    this.#first[link] = behind;
    if (behind === NONE) this.#last[link] = NONE;
    else this.#ahead[behind] = NONE;
    this.#behind[car] = NONE;

    const over = this.position[car] - this.#length[link];
    const next = this.nextLinkOf(car);
    if (next === NONE) {
      this.state[car] = CarState.Arrived;
      this.arrivedAt[car] = this.time;
      return;
    }
    this.#lastOut[link] = car;
    this.#lastOutOdometer[link] = this.#odometer[car] - over;
    this.previousLink[car] = link;
    this.link[car] = next;
    // One node per step, so that no junction is jumped over.
    this.position[car] = Math.min(over, this.#length[next] - LINE_MARGIN);
    this.#crossing.push(car);
  }

  /** Puts a car into the list of its link, by its position. */
  #insert(car: number): void {
    const link = this.link[car];
    let behind: number = NONE;
    let ahead = this.#last[link];
    while (ahead !== NONE && this.position[ahead] < this.position[car]) {
      behind = ahead;
      ahead = this.#ahead[ahead];
    }
    this.#ahead[car] = ahead;
    this.#behind[car] = behind;
    if (ahead === NONE) this.#first[link] = car;
    else this.#behind[ahead] = car;
    if (behind === NONE) this.#last[link] = car;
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

  #hasGapAtHouse(car: number): boolean {
    const link = this.link[car];
    const position = this.position[car];
    const rear = position - CAR_LENGTH;
    let ahead: number = NONE;
    let behind = this.#first[link];
    while (behind !== NONE && this.position[behind] >= position) {
      ahead = behind;
      behind = this.#behind[behind];
    }
    const rearAhead =
      ahead === NONE
        ? this.#rearOfLastOut(link)
        : this.position[ahead] - CAR_LENGTH;
    if (rearAhead - position < STANDSTILL_GAP) return false;
    if (behind !== NONE) return this.#canStopBefore(behind, rear);
    // Nobody behind on this street: look at who is about to turn into it.
    return this.#links[link].previousLinks.every((previous) => {
      const first = this.#first[previous];
      return (
        first === NONE ||
        this.nextLinkOf(first) !== link ||
        this.#canStopBefore(first, this.#length[previous] + rear)
      );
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
