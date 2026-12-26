import { brakingDistance, STANDSTILL_GAP } from './carFollowing.js';
import type { JunctionRules, Movement } from './junctions.js';
import type { Signals } from '../../world/traffic/signalPlan.js';

/** What the junctions see of the traffic. Lengths are in metres. */
export interface TrafficView {
  readonly carLength: number;
  readonly linkLength: Float64Array;
  /** Per link: the id of its leftmost lane; one more entry than links. */
  readonly firstLane: Int32Array;
  /** Per lane: its link. */
  readonly linkOf: Int32Array;
  /** Per car. */
  readonly link: Int32Array;
  readonly lane: Int32Array;
  readonly position: Float64Array;
  readonly speed: Float64Array;
  readonly odometer: Float64Array;
  readonly isDriving: (car: number) => boolean;
  /** The neighbours in the same lane; -1 = none. */
  readonly ahead: Int32Array;
  readonly behind: Int32Array;
  /** A car of another lane that it has to wait for; -1 = none. */
  readonly heldBy: Int32Array;
  /** Per lane: the car nearest its end, and the one nearest its start. */
  readonly first: Int32Array;
  readonly last: Int32Array;
  /** The link after `link` on the car's route; -1 = out of the city. */
  readonly nextLink: (car: number, link: number) => number;
  /** The lane after `lane` on the car's route; -1 = it does not lead there. */
  readonly nextLane: (car: number, lane: number) => number;
}

const NONE = -1;
/** After this long (s) in front of a junction the others let a car in. */
const PATIENCE = 40;
/** After this long (s) the rules must be wrong: the car simply goes. */
const DEADLOCK = 120;
/** Slower than this (m/s), a car waits; and lets others in by turns. */
const JAM_SPEED = 3;
/** Drivers look this much further than they need for braking: m, and s. */
const EXTRA_REACH = 10;
const EXTRA_REACH_SECONDS = 1.5;
/** A car this close (m) to its line is waiting there. */
const LINE_REACH = 8;
/** A car this close (m) to a light keeps its green alive. */
const DETECTOR_LENGTH = 35;
/** Slower than this (m/s), a queue stands. */
const MOVING_SPEED = 0.5;
/** Seconds a standing car needs to be on its way. */
const TIME_TO_START = 3;
/** Free road this long (m) behind a junction is enough for anybody. */
const PLENTY_OF_ROOM = 60;
/** Order of asking: impatient cars, then by precedence, then by distance. */
const IMPATIENT_TIER = 1000;
const TIER = 10_000;

/** How a car crosses a junction. */
interface Crossing {
  movement: Movement;
  /** The lane it comes from, and the one it enters. */
  fromLane: number;
  toLane: number;
}

/** The right of a car to cross a junction, until its rear has left it. */
interface Pass extends Crossing {
  car: number;
  /** Odometer of the car at the middle of the junction. */
  at: number;
  /** Whether its front is past the middle. */
  isCrossed: boolean;
}

/** A car at its line that wants to be the next one to cross. */
interface Claim extends Crossing {
  car: number;
  distance: number;
  precedence: number;
  madeAt: number;
}

type Answer = 'yes' | 'occupied' | 'no-room' | 'too-early';

/** A junction a car would like to cross, seen from the car. */
interface Wish extends Crossing {
  /** Metres to the middle of the junction. */
  distance: number;
  /** Of the movement, or of the way into the wide junction it belongs to. */
  precedence: number;
}

/**
 * Who may cross which junction, and when. A car asks for a pass while it can
 * still brake comfortably. It gets one when no crossing car holds one, when
 * the cars it merges with leave a gap, and when there is room behind the
 * junction. Drivers with precedence ask first, which is all that precedence
 * means here. So crossing cars never meet, whatever the rules say.
 *
 * Lanes count: cars that enter the same road in two lanes do not meet.
 *
 * Junctions too close together to stop between are asked for together, and so
 * are all parts of a wide one where two divided roads cross.
 */
export class JunctionControl {
  /** Per car: metres to the line where it has to stop; `Infinity` = go. */
  readonly stopIn: Float64Array;
  /** Per car: the car of another road to follow into the next link, or -1. */
  readonly mergeAfter: Int32Array;
  /** Per car with `mergeAfter`: metres to the rear of that car. */
  readonly mergeGap: Float64Array;
  /**
   * Per car: the lane that ends before the way it wants to go, if that is
   * what stops it, or -1.
   */
  readonly wrongLane: Int32Array;
  /** Cars that were let go because the rules had locked them in. */
  freedCars = 0;

  #traffic: TrafficView;
  #rules: JunctionRules;
  #signals: Signals;
  #nextLinks: readonly (readonly number[])[];
  /** Per junction. */
  #passes: Pass[][];
  #claims: Claim[][];
  #claimedNodes: number[] = [];
  /** Junctions that may have a pass, each once. */
  #busyNodes: number[] = [];
  #isBusy: Uint8Array;
  /** Per car: the passes it has. */
  #passesOf: Pass[][];
  /** Per car: the step in which it began to wait at a line, since it crossed
   * the last junction; `Infinity` = it does not wait. */
  #waitsSince: Float64Array;
  /** Per car: seconds of waiting without a break in front of a free road. */
  #locked: Float64Array;
  #tickSeconds: number;
  #stepCount = 0;
  /** Per link: the junction its light belongs to, or -1. */
  #litJunction: Int32Array;
  /** Per car: the junction whose light it passed last, or -1. */
  #enteredOn: Int32Array;
  /** Per link: the last step in which its red held a car on a road before. */
  #heldInStep: Int32Array;

  // One step.
  #asking: number[] = [];
  #order: Float64Array;
  #leaderRear = 0;
  #wishes: Wish[] = [];

  constructor(
    traffic: TrafficView,
    rules: JunctionRules,
    signals: Signals,
    nextLinks: readonly (readonly number[])[],
    nodeCount: number,
    tickSeconds: number,
  ) {
    const cars = traffic.link.length;
    this.#traffic = traffic;
    this.#rules = rules;
    this.#signals = signals;
    this.#nextLinks = nextLinks;
    this.#tickSeconds = tickSeconds;
    this.#passes = Array.from({ length: nodeCount }, () => []);
    this.#claims = Array.from({ length: nodeCount }, () => []);
    this.#isBusy = new Uint8Array(nodeCount);
    this.#passesOf = Array.from({ length: cars }, () => []);
    this.#waitsSince = new Float64Array(cars).fill(Infinity);
    this.#locked = new Float64Array(cars);
    this.#order = new Float64Array(cars);
    const links = traffic.linkLength.length;
    this.#litJunction = new Int32Array(links).fill(NONE);
    signals.layout.junctions.forEach((phases, junction) => {
      for (const link of phases.flat()) this.#litJunction[link] = junction;
    });
    this.#enteredOn = new Int32Array(cars).fill(NONE);
    this.#heldInStep = new Int32Array(links).fill(-2);
    this.stopIn = new Float64Array(cars).fill(Infinity);
    this.mergeAfter = new Int32Array(cars).fill(NONE);
    this.mergeGap = new Float64Array(cars);
    this.wrongLane = new Int32Array(cars).fill(NONE);
  }

  /** Decides for every car near a junction or a light. */
  step(): void {
    this.stopIn.fill(Infinity);
    this.mergeAfter.fill(NONE);
    this.wrongLane.fill(NONE);
    this.#signals.step(this.#tickSeconds, (link) => this.#isWaitedFor(link));
    this.#dropUsedPasses();
    this.#collectAsking();
    for (const car of this.#asking) this.#ask(car);
    this.#dropOldClaims();
    this.#lineUpMerges();
  }

  #isWaitedFor(link: number): boolean {
    // Where there is no place before the light, they wait a junction earlier.
    if (this.#heldInStep[link] >= this.#stepCount - 1) return true;
    const { firstLane, first, behind, position } = this.#traffic;
    const light = this.#signals.layout.stopAt[link];
    for (let lane = firstLane[link]; lane < firstLane[link + 1]; lane++) {
      for (let car = first[lane]; car !== NONE; car = behind[car]) {
        if (position[car] < light - DETECTOR_LENGTH) break;
        if (position[car] <= light) return true;
      }
    }
    return false;
  }

  /**
   * Whether a car may still change lanes: not when it is too late to stop
   * before a junction it is allowed to cross. It loses its passes, and asks
   * again from its new lane.
   */
  letGoOfPasses(car: number): boolean {
    if (this.#isInside(this.#traffic.link[car])) return false;
    const braking = brakingDistance(this.#traffic.speed[car]);
    const passes = this.#passesOf[car];
    for (const { at, movement } of passes) {
      const distance = at - this.#traffic.odometer[car];
      if (distance - movement.setback < braking) return false;
    }
    this.#dropBeyond(car, 0);
    return true;
  }

  #dropUsedPasses(): void {
    const { odometer, carLength, isDriving } = this.#traffic;
    let kept = 0;
    for (const node of this.#busyNodes) {
      const passes = this.#passes[node];
      for (let i = passes.length - 1; i >= 0; i--) {
        const pass = passes[i];
        const { car, movement, at } = pass;
        // Not when it gets the pass: it may have to give it back.
        if (!pass.isCrossed && odometer[car] >= at) {
          pass.isCrossed = true;
          this.#waitsSince[car] = Infinity;
        }
        const isInUse =
          isDriving(car) && odometer[car] < at + movement.clearance + carLength;
        if (!isInUse) this.#drop(pass);
      }
      if (passes.length > 0) this.#busyNodes[kept++] = node;
      else this.#isBusy[node] = 0;
    }
    this.#busyNodes.length = kept;
  }

  /** A claim is made again in every step, and seen until the next one ends. */
  #dropOldClaims(): void {
    let kept = 0;
    for (const node of this.#claimedNodes) {
      const claims = this.#claims[node].filter(
        (claim) => claim.madeAt === this.#stepCount,
      );
      this.#claims[node] = claims;
      if (claims.length > 0) this.#claimedNodes[kept++] = node;
    }
    this.#claimedNodes.length = kept;
    this.#stepCount++;
  }

  #drop(pass: Pass): void {
    const atNode = this.#passes[pass.movement.node];
    atNode.splice(atNode.indexOf(pass), 1);
    const ofCar = this.#passesOf[pass.car];
    ofCar.splice(ofCar.indexOf(pass), 1);
  }

  // ── Who asks, in which order ─────────────────────────

  /** Between the carriageways of a wide junction, where nobody may wait. */
  #isInside(link: number): boolean {
    return this.#rules.insideJunction.has(link);
  }

  #reach(car: number): number {
    const speed = this.#traffic.speed[car];
    return brakingDistance(speed) + speed * EXTRA_REACH_SECONDS + EXTRA_REACH;
  }

  #collectAsking(): void {
    const { first, behind, position, linkLength, linkOf } = this.#traffic;
    const { stopAt } = this.#signals.layout;
    this.#asking.length = 0;
    for (let lane = 0; lane < first.length; lane++) {
      let car = first[lane];
      if (car === NONE) continue;
      const link = linkOf[lane];
      // A light far from the junction stops cars long before its end.
      const target = Math.min(linkLength[link], stopAt[link] || Infinity);
      for (; car !== NONE; car = behind[car]) {
        const distance = linkLength[link] - position[car];
        const isNear =
          target - position[car] < this.#reach(car) + PLENTY_OF_ROOM / 4 ||
          this.#isInside(link);
        if (!isNear) {
          // It fell back behind a jam: what it was promised is free again.
          if (this.#passesOf[car].length === 0) break;
          this.#dropBeyond(car, distance - 1);
          continue;
        }
        this.#order[car] = this.#urgencyOf(car, link, distance);
        this.#asking.push(car);
      }
    }
    const order = this.#order;
    this.#asking.sort((a, b) => order[b] - order[a] || a - b);
  }

  #urgencyOf(car: number, link: number, distance: number): number {
    const next = this.#traffic.nextLink(car, link);
    const movement = this.#movementOf(link, next);
    const tier = this.#isImpatient(car)
      ? IMPATIENT_TIER
      : (movement?.precedence ?? 0);
    return tier * TIER - distance;
  }

  #movementOf(link: number, next: number): Movement | null {
    if (next === NONE) return null;
    return this.#rules.movementsFrom[link][this.#nextLinks[link].indexOf(next)];
  }

  // ── One car asks ─────────────────────────────────────

  /**
   * Walks along the car's route as far as it has to look, and settles how far
   * it may drive: `stopIn`, and a pass for every junction before that.
   */
  #ask(car: number): void {
    const { link: linkOf, position, speed, linkLength } = this.#traffic;
    const { nextLink, nextLane, carLength, ahead } = this.#traffic;
    const { last: lastOn, heldBy } = this.#traffic;
    const reach = this.#reach(car);
    const braking = brakingDistance(speed[car]);
    const wishes = this.#wishes;
    wishes.length = 0;
    let link = linkOf[car];
    let lane = this.#traffic.lane[car];
    let start = -position[car];
    let leader = ahead[car];
    // The line before the wide junction the walk is in, or before the next one.
    let entry = NaN;
    let entryPrecedence = 0;
    let enteredOn = this.#enteredOn[car];
    /** Metres of the current link that belong to the junction before it. */
    let blocked = 0;
    for (;;) {
      const next = nextLink(car, link);
      const movement = this.#movementOf(link, next);
      const distance = start + linkLength[link];
      const line = distance - (movement?.setback ?? 0);
      const toLight = start + this.#signals.layout.stopAt[link];
      const litJunction = this.#litJunction[link];
      const isOwnLink = link === linkOf[car];
      // Who came in on green clears the junction: a second light in the middle
      // of it, with no place to wait before it, may never be green with the
      // first one.
      const isClearing =
        !isOwnLink &&
        litJunction !== NONE &&
        litJunction === enteredOn &&
        this.#signals.layout.stopAt[link] - blocked < carLength;
      if (
        toLight >= 0 &&
        toLight >= braking &&
        !isClearing &&
        this.#isRed(link)
      ) {
        if (!isOwnLink && toLight < DETECTOR_LENGTH) {
          this.#heldInStep[link] = this.#stepCount;
        }
        // A light may hang beyond the place where a car is out of the way.
        const isLineFirst = line >= braking && line < toLight;
        this.#stop(car, isLineFirst ? line : toLight);
        return;
      }
      if (litJunction !== NONE) {
        enteredOn = litJunction;
        if (isOwnLink) this.#enteredOn[car] = litJunction;
      }
      const isInside = this.#isInside(link);
      if (!isInside) {
        entry = line;
        entryPrecedence = movement?.precedence ?? 0;
      }
      // `NaN` when the car is in the junction already: it has to get out.
      const canStayOut = entry > 0 && entry >= braking;
      const precedence =
        isInside && canStayOut ? entryPrecedence : (movement?.precedence ?? 0);
      const last = wishes[wishes.length - 1];
      const hasPlaceToStop =
        !isInside &&
        (!last ||
          distance > last.distance + last.movement.clearance + carLength * 2);
      if (line > reach && hasPlaceToStop) {
        this.#dropBeyond(car, distance - 1);
        break;
      }
      if (next === NONE) break;
      const toLane = nextLane(car, lane);
      if (toLane === NONE) {
        this.wrongLane[car] = lane;
        this.#stop(car, line);
        return;
      }
      if (movement) {
        const wish: Wish = {
          movement,
          fromLane: lane,
          toLane,
          distance,
          precedence,
        };
        const isBehindStopped =
          this.#isStopped(leader) || this.#isStopped(heldBy[car]);
        if (this.#passOf(car, movement)) {
          // Give it back while there is time, if the way is not free any more.
          const isUseless =
            isBehindStopped ||
            !this.#hasRoom(car, wish) ||
            // In a jam a pass is soon in the way of those who take turns.
            (speed[car] < JAM_SPEED && this.#isClaimed(car, wish));
          if (isUseless && canStayOut) {
            this.#stop(car, entry);
            return;
          }
        } else {
          const answer: Answer = isBehindStopped
            ? 'too-early'
            : this.#answer(car, wish, wishes);
          if (answer !== 'yes') {
            if (!this.#insist(car, wish, answer)) {
              this.#stop(car, canStayOut ? entry : line);
              return;
            }
          }
          wishes.push(wish);
        }
      }
      start += linkLength[link];
      blocked = movement?.clearance ?? 0;
      link = next;
      lane = toLane;
      if (leader === NONE && lastOn[lane] !== car) leader = lastOn[lane];
    }
    this.#grant(car, wishes);
  }

  #isRed(link: number): boolean {
    const color = this.#signals.colorOf(link);
    return color === 'red' || color === 'yellow';
  }

  /** Whether there is a car that stands, or has to at the end of its link. */
  #isStopped(car: number): boolean {
    if (car === NONE) return false;
    const { link: linkOf, speed, nextLink } = this.#traffic;
    if (speed[car] < MOVING_SPEED) return true;
    const link = linkOf[car];
    const movement = this.#movementOf(link, nextLink(car, link));
    return movement !== null && this.#passOf(car, movement) === undefined;
  }

  #passOf(car: number, movement: Movement): Pass | undefined {
    return this.#passesOf[car].find((pass) => pass.movement === movement);
  }

  /** How the ways of two cars meet at a junction. */
  #meeting(a: Crossing, b: Crossing): 'cross' | 'merge' | 'none' {
    const lanes = a.toLane - b.toLane;
    const sides = a.movement.side - b.movement.side;
    if (a.movement.from === b.movement.from) {
      if (a.fromLane === b.fromLane) return 'none';
      if (lanes === 0) return 'merge';
      // One that leaves a ring, or missed its lane, cuts across the others.
      const isCutting =
        a.movement.to !== b.movement.to &&
        (a.fromLane - b.fromLane) * sides < 0;
      return isCutting ? 'cross' : 'none';
    }
    if (a.movement.crosses.includes(b.movement.id)) return 'cross';
    if (a.movement.to !== b.movement.to) return 'none';
    if (lanes === 0) return 'merge';
    // Side by side into two lanes, unless each wants the lane of the other.
    return sides * lanes > 0 ? 'none' : 'cross';
  }

  #answer(car: number, wish: Wish, wishes: readonly Wish[]): Answer {
    const { movement, distance } = wish;
    const { odometer, speed } = this.#traffic;
    const first = wishes[0];
    const line = first
      ? first.distance - first.movement.setback
      : distance - movement.setback;
    if (line > movement.lookAhead) return 'too-early';
    if (!this.#hasRoom(car, wish)) return 'no-room';
    for (const pass of this.#passes[movement.node]) {
      const other = pass.car;
      if (other === car) continue;
      const meeting = this.#meeting(wish, pass);
      if (meeting === 'cross') return 'occupied';
      if (meeting === 'none') continue;
      const otherDistance = pass.at - odometer[other];
      // Past the junction it is simply the car ahead.
      if (otherDistance <= 0) continue;
      if (
        !this.#fits(distance, speed[car], otherDistance, speed[other]) &&
        !this.#fits(otherDistance, speed[other], distance, speed[car])
      ) {
        return 'occupied';
      }
    }
    if (this.#isClaimed(car, wish)) return 'occupied';
    return 'yes';
  }

  /** Whether another car goes first that is waiting at its line. */
  #isClaimed(car: number, wish: Wish): boolean {
    const { movement, distance } = wish;
    const speed = this.#traffic.speed[car];
    for (const claim of this.#claims[movement.node]) {
      if (claim.car === car) continue;
      const meeting = this.#meeting(wish, claim);
      if (meeting === 'none') continue;
      const isMerging = meeting === 'merge';
      if (!this.#givesWayTo(car, wish, claim)) continue;
      // Leave it the time to get going.
      const spare = distance - speed * TIME_TO_START;
      if (!isMerging || !this.#fits(spare, speed, claim.distance, 0)) {
        return true;
      }
    }
    return false;
  }

  #isImpatient(car: number): boolean {
    const steps = this.#stepCount - this.#waitsSince[car];
    return steps * this.#tickSeconds > PATIENCE;
  }

  /** Whether a car lets the one at the line of another road go first. */
  #givesWayTo(
    car: number,
    { movement, precedence }: Wish,
    claim: Claim,
  ): boolean {
    const isImpatient = this.#isImpatient(car);
    const isOtherImpatient = this.#isImpatient(claim.car);
    if (isImpatient !== isOtherImpatient) return isOtherImpatient;
    // Where two roads become one, slow cars take turns.
    const isTakingTurns =
      claim.movement.to === movement.to &&
      this.#traffic.speed[car] < JAM_SPEED &&
      !movement.onRing;
    const lead = claim.precedence - precedence;
    if (!isImpatient && !isTakingTurns && lead !== 0) return lead > 0;
    const delay = this.#waitsSince[claim.car] - this.#waitsSince[car];
    // Neither waits: `Infinity - Infinity`.
    return delay < 0 || (!(delay > 0) && claim.car < car);
  }

  /** Whether a car can follow another one, both seen from the same place. */
  #fits(
    distance: number,
    speed: number,
    leaderDistance: number,
    leaderSpeed: number,
  ): boolean {
    const gap = distance - leaderDistance - this.#traffic.carLength;
    return (
      gap >= STANDSTILL_GAP + speed * 0.5 + brakingDistance(speed, leaderSpeed)
    );
  }

  /** Whether the car could stand behind the junction without blocking it. */
  #hasRoom(car: number, { movement, toLane, distance }: Wish): boolean {
    // It needs a place behind the whole junction, which it asks for as well.
    if (!movement.keepsClear || this.#isInside(movement.to)) return true;
    const { carLength, odometer, speed } = this.#traffic;
    const place = carLength + STANDSTILL_GAP;
    let needed = movement.clearance + place;
    // Those who go in before this car need a place as well.
    for (const pass of this.#passes[movement.node]) {
      const other = pass.at - odometer[pass.car];
      if (pass.car === car || pass.toLane !== toLane) continue;
      const isFirst = other < distance || this.#isInside(pass.movement.from);
      if (other > 0 && isFirst) needed += place;
    }
    const leader = this.#leaderBehind(car, toLane);
    if (leader === NONE) return true;
    // Where its rear would be if it braked now.
    return this.#leaderRear + brakingDistance(speed[leader]) >= needed;
  }

  /**
   * The first car behind the junction on the way of `car`, or -1 when the road
   * is empty; `#leaderRear` tells how far behind (m) its rear is.
   */
  #leaderBehind(car: number, toLane: number): number {
    const { carLength, last, position, linkLength } = this.#traffic;
    const { linkOf, nextLane } = this.#traffic;
    let free = 0;
    for (
      let lane = toLane;
      lane !== NONE && free < PLENTY_OF_ROOM;
      lane = nextLane(car, lane)
    ) {
      const leader = last[lane];
      if (leader === car) break;
      if (leader !== NONE) {
        this.#leaderRear = free + position[leader] - carLength;
        return leader;
      }
      free += linkLength[linkOf[lane]];
    }
    return NONE;
  }

  /** Counts the waiting; true when the car goes against all rules. */
  #insist(car: number, wish: Wish, answer: Answer): boolean {
    const { movement } = wish;
    const { speed, carLength } = this.#traffic;
    const leader = this.#leaderBehind(car, wish.toLane);
    // A full road that moves will have a place soon. One that stands will not,
    // and whoever cannot go must not keep the others waiting.
    const willHaveRoom =
      answer === 'no-room' &&
      movement.crosses.length === 0 &&
      speed[leader] > MOVING_SPEED;
    if (answer !== 'occupied' && !willHaveRoom) return false;
    const first = this.#wishes[0] ?? wish;
    const line = first.distance - first.movement.setback;
    if (speed[car] >= JAM_SPEED || line > LINE_REACH) return false;
    this.#waitsSince[car] = Math.min(this.#waitsSince[car], this.#stepCount);
    const place = movement.clearance + carLength + STANDSTILL_GAP;
    const isRoadFree =
      (leader === NONE || this.#leaderRear > place) &&
      this.#areLanesFree(movement.to, place);
    const isLocked = answer === 'occupied' && isRoadFree;
    this.#locked[car] = isLocked ? this.#locked[car] + this.#tickSeconds : 0;
    if (this.#locked[car] > DEADLOCK) {
      this.freedCars++;
      this.#locked[car] = 0;
      return true;
    }
    for (const earlier of this.#wishes) this.#claim(car, earlier);
    this.#claim(car, wish);
    return false;
  }

  /** Whether no car stands in the first metres of any lane of a link. */
  #areLanesFree(link: number, place: number): boolean {
    const { firstLane, last, position, carLength } = this.#traffic;
    for (let lane = firstLane[link]; lane < firstLane[link + 1]; lane++) {
      const car = last[lane];
      if (car !== NONE && position[car] - carLength <= place) return false;
    }
    return true;
  }

  #claim(car: number, wish: Wish): void {
    const { node } = wish.movement;
    const claims = this.#claims[node];
    if (claims.length === 0) this.#claimedNodes.push(node);
    claims.push({ ...wish, car, madeAt: this.#stepCount });
  }

  /**
   * The car has to stop in `line` metres. Junctions before that are crossed
   * only if it can wait behind them.
   */
  #stop(car: number, line: number): void {
    const { carLength } = this.#traffic;
    const wishes = this.#wishes;
    let stopIn = line;
    while (wishes.length > 0) {
      const { movement, distance } = wishes[wishes.length - 1];
      if (
        !this.#isInside(movement.to) &&
        (!movement.keepsClear ||
          stopIn - carLength >= distance + movement.clearance)
      ) {
        break;
      }
      stopIn = distance - movement.setback;
      wishes.pop();
    }
    this.stopIn[car] = Math.max(0, stopIn);
    this.#grant(car, wishes);
    this.#dropBeyond(car, stopIn);
  }

  /** Gives back the passes for what lies more than `distance` (m) ahead. */
  #dropBeyond(car: number, distance: number): void {
    const passes = this.#passesOf[car];
    for (let i = passes.length - 1; i >= 0; i--) {
      if (passes[i].at - this.#traffic.odometer[car] > distance) {
        this.#drop(passes[i]);
      }
    }
  }

  #grant(car: number, wishes: readonly Wish[]): void {
    for (const { movement, fromLane, toLane, distance } of wishes) {
      const { node } = movement;
      if (!this.#isBusy[node]) {
        this.#isBusy[node] = 1;
        this.#busyNodes.push(node);
      }
      const at = this.#traffic.odometer[car] + distance;
      const isCrossed = false;
      const pass: Pass = { car, movement, fromLane, toLane, at, isCrossed };
      this.#passes[node].push(pass);
      this.#passesOf[car].push(pass);
    }
  }

  /** Lets every car follow the one that enters the same link before it. */
  #lineUpMerges(): void {
    const { odometer, carLength } = this.#traffic;
    for (const node of this.#busyNodes) {
      const passes = this.#passes[node];
      if (passes.length < 2) continue;
      for (const { car, fromLane, toLane, at } of passes) {
        const distance = at - odometer[car];
        if (distance <= 0) continue;
        let leader: Pass | undefined;
        let leaderDistance = -Infinity;
        for (const other of passes) {
          const otherDistance = other.at - odometer[other.car];
          if (other.toLane !== toLane || other.car === car) continue;
          if (otherDistance <= 0 || otherDistance > distance) continue;
          if (otherDistance > leaderDistance) {
            leader = other;
            leaderDistance = otherDistance;
          }
        }
        if (leader && leader.fromLane !== fromLane) {
          const gap = distance - leaderDistance - carLength;
          // The nearest one counts when a car merges twice in a row.
          if (this.mergeAfter[car] === NONE || gap < this.mergeGap[car]) {
            this.mergeAfter[car] = leader.car;
            this.mergeGap[car] = gap;
          }
        }
      }
    }
  }
}
