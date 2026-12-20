// Runs in the default (Node) environment on purpose: the session must not
// need a DOM. No jsdom here — the only browser globals are the stubs below.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setupImageMock } from '../../../helpers/setupImageMock.js';

setupImageMock();

const stored = new Map<string, string>();
let refuseWrites = false;
vi.stubGlobal('localStorage', {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => {
    if (refuseWrites) throw new Error('QuotaExceededError');
    stored.set(key, value);
  },
  removeItem: (key: string) => void stored.delete(key),
  clear: () => stored.clear(),
});
// The KEYS car's `Controls` registers its key listeners on `document` (a
// known leftover of the car layer). That is all the session's cars touch.
vi.stubGlobal('document', {
  addEventListener: () => {},
  removeEventListener: () => {},
});

import type { Car, CarInfo } from '../../../../ts/car/car.js';
import { DEFAULT_CAR_CONFIG } from '../../../../ts/car/config.js';
import {
  DEFAULT_TRAINING_SETTINGS,
  TrainingSession,
  resolveInitialTrainingConfig,
} from '../../../../ts/simulation/genetics/trainingSession.js';
import type { TrainingSettings } from '../../../../ts/simulation/genetics/trainingSession.js';
import { mulberry32 } from '../../../../ts/math/utils.js';

const CAR_CONFIG: CarInfo = {
  ...DEFAULT_CAR_CONFIG,
  sensor: { ...DEFAULT_CAR_CONFIG.sensor },
};

const SETTINGS: TrainingSettings = {
  carCount: 6,
  poolSize: 2,
  mutationRate: 0.1,
  idleRange: 1000,
};

/** A session whose fitness is whatever the test assigns to each car. */
function makeSession(settings: Partial<TrainingSettings> = {}): {
  session: TrainingSession;
  score: Map<Car, number>;
  onCarsCreated: ReturnType<typeof vi.fn<(cars: Car[]) => void>>;
} {
  const score = new Map<Car, number>();
  const onCarsCreated = vi.fn<(cars: Car[]) => void>();
  const session = new TrainingSession({
    evaluateFitness: (car) => score.get(car) ?? 0,
    getStartInfo: () => ({ x: 10, y: 20, angle: 0.5 }),
    onCarsCreated,
    settings: { ...SETTINGS, ...settings },
    carConfig: CAR_CONFIG,
  });
  return { session, score, onCarsCreated };
}

const aiCars = (session: TrainingSession): Car[] =>
  session.cars.filter((c) => c.type !== 'KEYS');

const brainJson = (car: Car): string => JSON.stringify(car.brain);

beforeEach(() => {
  stored.clear();
  refuseWrites = false;
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('TrainingSession — runs without a DOM', () => {
  it('has no window, and no element or canvas constructor, to lean on', () => {
    expect(typeof window).toBe('undefined');
    expect(typeof HTMLElement).toBe('undefined');
    expect(typeof customElements).toBe('undefined');
  });

  it('starts empty', () => {
    const { session } = makeSession();
    expect(session.cars).toEqual([]);
    expect(session.bestCar).toBeNull();
    expect(session.bestPool).toEqual([]);
    expect(session.prevPoolCars).toEqual([]);
    expect(session.iteration).toBe(0);
    expect(session.maxDistancePassed).toBe(0);
    expect(session.idleEnabled).toBe(false);
  });

  it('exports the defaults the panel falls back to', () => {
    expect(DEFAULT_TRAINING_SETTINGS).toEqual({
      carCount: 100,
      poolSize: 5,
      mutationRate: 0.1,
      idleRange: 1000,
    });
  });
});

describe('TrainingSession — populations', () => {
  it('initializeCars builds the KEYS car first, then carCount AI cars', () => {
    const { session, onCarsCreated } = makeSession();
    session.initializeCars();

    expect(session.cars).toHaveLength(7);
    expect(session.cars[0].type).toBe('KEYS');
    expect(aiCars(session)).toHaveLength(6);
    expect(session.bestCar).toBe(session.cars[0]);
    expect(session.iteration).toBe(0);
    expect(onCarsCreated).toHaveBeenCalledTimes(1);
    expect(onCarsCreated).toHaveBeenCalledWith(session.cars);
  });

  it('spawns every car at the start pose with the car config', () => {
    const { session } = makeSession();
    session.initializeCars();
    for (const car of session.cars) {
      expect(car.x).toBe(10);
      expect(car.y).toBe(20);
      expect(car.angle).toBe(0.5);
      expect(car.width).toBe(CAR_CONFIG.width);
    }
  });

  it('a car count of 0 leaves only the KEYS car, which stays the best car', () => {
    const { session } = makeSession({ carCount: 0 });
    session.initializeCars();
    expect(session.cars).toHaveLength(1);

    session.updateBestCarAndPool();
    expect(session.bestPool).toEqual([]);
    expect(session.bestCar).toBe(session.cars[0]);
    expect(session.bestCar?.type).toBe('KEYS');
  });

  it('with nothing stored, no car inherits a brain', () => {
    const { session } = makeSession();
    session.initializeCars();
    expect(session.prevPoolCars).toEqual([]);
  });

  it('settings pushed in take effect at the next population', () => {
    const { session } = makeSession();
    session.initializeCars();
    session.setSettings({ ...SETTINGS, carCount: 3 });
    expect(session.settings.carCount).toBe(3);
    expect(aiCars(session)).toHaveLength(6);

    session.newTraining();
    expect(aiCars(session)).toHaveLength(3);
  });

  it('copies the settings object it is given', () => {
    const mine = { ...SETTINGS };
    const { session } = makeSession();
    session.setSettings(mine);
    mine.carCount = 999;
    expect(session.settings.carCount).toBe(6);
  });

  it('a new car config is used by the next population', () => {
    const { session } = makeSession();
    session.initializeCars();
    session.setCarConfig({ ...CAR_CONFIG, width: 41 });
    expect(session.carConfig.width).toBe(41);
    session.newTraining();
    expect(session.cars.every((c) => c.width === 41)).toBe(true);
  });
});

describe('TrainingSession — best car and pool', () => {
  it('selects the top poolSize AI cars by fitness, best first', () => {
    const { session, score } = makeSession();
    session.initializeCars();
    const ai = aiCars(session);
    score.set(ai[4], 30);
    score.set(ai[1], 50);
    score.set(ai[2], 10);
    score.set(session.cars[0], 1000); // the KEYS car never enters the pool

    session.updateBestCarAndPool();
    expect(session.bestPool).toEqual([ai[1], ai[4]]);
    expect(session.bestCar).toBe(ai[1]);
  });

  it('follows a changed pool size on the next update', () => {
    const { session, score } = makeSession();
    session.initializeCars();
    const ai = aiCars(session);
    ai.forEach((car, i) => score.set(car, i));
    session.setSettings({ ...SETTINGS, poolSize: 4 });
    session.updateBestCarAndPool();
    expect(session.bestPool).toEqual([ai[5], ai[4], ai[3], ai[2]]);
  });

  it('poolRows are plain data for the table', () => {
    const { session, score } = makeSession();
    session.initializeCars();
    const ai = aiCars(session);
    score.set(ai[0], 70);
    score.set(ai[3], 90);
    ai[3].speed = -2;
    session.updateBestCarAndPool();

    expect(session.poolRows()).toEqual([
      { name: ai[3].name, speed: -2, fitness: 90 },
      { name: ai[0].name, speed: 0, fitness: 70 },
    ]);
  });

  it('keeps the largest distance seen', () => {
    const { session } = makeSession();
    session.updateDistance(40);
    session.updateDistance(25);
    expect(session.maxDistancePassed).toBe(40);
    session.updateDistance(41);
    expect(session.maxDistancePassed).toBe(41);
  });
});

describe('TrainingSession — the genetic step', () => {
  it('nextGeneration counts up, resets the distance and keeps the top brains', () => {
    const { session, score, onCarsCreated } = makeSession();
    session.initializeCars();
    const ai = aiCars(session);
    score.set(ai[2], 80);
    score.set(ai[5], 60);
    const winners = [brainJson(ai[2]), brainJson(ai[5])];
    session.updateDistance(123);

    session.nextGeneration();

    expect(session.iteration).toBe(1);
    expect(session.maxDistancePassed).toBe(0);
    expect(onCarsCreated).toHaveBeenCalledTimes(2);
    expect(session.cars).toHaveLength(7);
    expect(session.cars).not.toContain(ai[2]);
    expect(session.bestPool).toEqual([]);
    expect(session.bestCar).toBe(session.cars[0]);

    // The first poolSize AI cars carry the winners' brains unchanged and
    // are labelled with the rank they inherited.
    const next = aiCars(session);
    expect(session.prevPoolCars).toEqual([next[0], next[1]]);
    expect(session.prevPoolCars.map(brainJson)).toEqual(winners);
    expect(session.prevPoolCars.map((c) => c.name)).toEqual(['1', '2']);
    // The rest are mutations of the pool, not copies of the winner.
    expect(next.slice(2).map(brainJson)).not.toContain(winners[0]);
  });

  it('counts every generation', () => {
    const { session } = makeSession();
    session.initializeCars();
    session.nextGeneration();
    session.nextGeneration();
    session.nextGeneration();
    expect(session.iteration).toBe(3);
  });

  it('newTraining goes back to generation 0 and seeds from the stored pool', () => {
    const { session, score } = makeSession();
    session.initializeCars();
    const ai = aiCars(session);
    score.set(ai[1], 5);
    score.set(ai[4], 9);
    expect(session.save().persistFailed).toBe(false);
    const saved = [brainJson(ai[4]), brainJson(ai[1])];
    session.nextGeneration();
    session.updateDistance(77);

    session.newTraining();

    expect(session.iteration).toBe(0);
    expect(session.maxDistancePassed).toBe(0);
    expect(session.prevPoolCars.map(brainJson)).toEqual(saved);
  });

  it('newTraining after discardPool starts from fresh brains', () => {
    const { session, score } = makeSession();
    session.initializeCars();
    score.set(aiCars(session)[0], 5);
    session.save();
    session.discardPool();

    session.newTraining();
    expect(session.prevPoolCars).toEqual([]);
  });
});

describe('TrainingSession — the stored pool', () => {
  it('reports nothing stored as null', () => {
    const { session } = makeSession();
    expect(session.storedPool()).toBeNull();
  });

  it('save stores the top pool and the next read sees it', () => {
    const { session, score } = makeSession();
    session.initializeCars();
    const ai = aiCars(session);
    score.set(ai[3], 12);
    score.set(ai[0], 8);
    expect(session.storedPool()).toBeNull(); // read and cached

    const result = session.save();

    expect(result).toEqual({ persistFailed: false, selected: [] });
    const pool = session.storedPool();
    expect(pool).toHaveLength(2);
    expect(JSON.stringify(pool?.[0].brain)).toBe(brainJson(ai[3]));
    expect(JSON.parse(stored.get('bestPool') ?? 'null')).toEqual(pool);
  });

  it('save returns the selected pool rows in rank order, dropping stale ones', () => {
    const { session, score } = makeSession();
    session.initializeCars();
    const ai = aiCars(session);
    score.set(ai[3], 12);
    score.set(ai[0], 8);

    const { selected } = session.save(new Set([7, 1, 0]));
    expect(selected).toEqual([
      { car: ai[3], poolPosition: 0 },
      { car: ai[0], poolPosition: 1 },
    ]);
  });

  it('save reports a refused write instead of throwing', () => {
    const { session, score } = makeSession();
    session.initializeCars();
    score.set(aiCars(session)[0], 1);
    refuseWrites = true;

    expect(session.save()).toEqual({ persistFailed: true, selected: [] });
    expect(stored.has('bestPool')).toBe(false);
  });

  it('save with no AI cars stores nothing and is not a failure', () => {
    const { session } = makeSession({ carCount: 0 });
    session.initializeCars();
    expect(session.save(new Set([0]))).toEqual({
      persistFailed: false,
      selected: [],
    });
    expect(stored.has('bestPool')).toBe(false);
  });

  it('storePool and discardPool are seen by the next read', () => {
    const { session } = makeSession();
    expect(session.storedPool()).toBeNull();

    expect(session.storePool([CAR_CONFIG])).toBe(true);
    expect(session.storedPool()).toEqual([CAR_CONFIG]);

    session.discardPool();
    expect(session.storedPool()).toBeNull();
    expect(stored.has('bestPool')).toBe(false);
  });

  it('storePool refuses an empty pool and keeps what was stored', () => {
    const { session } = makeSession();
    session.storePool([CAR_CONFIG]);
    expect(session.storePool([])).toBe(false);
    expect(session.storedPool()).toEqual([CAR_CONFIG]);
  });

  it('reads storage once between changes', () => {
    const { session } = makeSession();
    session.storePool([CAR_CONFIG]);
    const first = session.storedPool();
    stored.set('bestPool', '[]'); // changed behind the session's back
    expect(session.storedPool()).toBe(first);
  });
});

describe('resolveInitialTrainingConfig', () => {
  const active: CarInfo = { ...CAR_CONFIG, width: 33 };

  it('prefers the stored pool: its first car and its size', () => {
    const pooled: CarInfo = { ...CAR_CONFIG, width: 44 };
    stored.set('bestPool', JSON.stringify([pooled, pooled, pooled]));
    expect(resolveInitialTrainingConfig(CAR_CONFIG, [active])).toEqual({
      carConfig: pooled,
      poolSize: 3,
    });
  });

  it('falls back to the first selected store car, leaving the pool size', () => {
    expect(resolveInitialTrainingConfig(CAR_CONFIG, [active])).toEqual({
      carConfig: active,
      poolSize: null,
    });
  });

  it('changes nothing when there is neither', () => {
    expect(resolveInitialTrainingConfig(CAR_CONFIG, [])).toEqual({
      carConfig: null,
      poolSize: null,
    });
  });

  it('migrates a legacy stored brain into the unified pool', () => {
    stored.set('bestBrain', JSON.stringify({ levels: [] }));
    const result = resolveInitialTrainingConfig(CAR_CONFIG, []);
    expect(result.poolSize).toBe(1);
    expect(result.carConfig?.brain).toEqual({ levels: [] });
    expect(stored.has('bestPool')).toBe(true);
    expect(stored.has('bestBrain')).toBe(false);
  });
});

describe('TrainingSession with an injected random source', () => {
  /** Two generations of a seeded run, as the brains of every AI car. */
  function run(seed: number | null): string[][] {
    const score = new Map<Car, number>();
    const session = new TrainingSession({
      evaluateFitness: (car) => score.get(car) ?? 0,
      getStartInfo: () => ({ x: 10, y: 20, angle: 0.5 }),
      settings: { ...SETTINGS },
      carConfig: CAR_CONFIG,
      rng: seed === null ? undefined : mulberry32(seed),
    });
    session.initializeCars();
    const first = aiCars(session).map(brainJson);
    // Rank the cars by their position, so the pool is the same every run.
    aiCars(session).forEach((car, i) => score.set(car, i));
    session.nextGeneration();
    return [first, aiCars(session).map(brainJson)];
  }

  it('repeats the first population and the next generation for a seed', () => {
    const a = run(21);
    const b = run(21);
    expect(a[0]).toEqual(b[0]);
    expect(a[1]).toEqual(b[1]);
    // The populations are real: brains differ from car to car.
    expect(new Set(a[0]).size).toBe(SETTINGS.carCount);
  });

  it('gives a different run for a different seed', () => {
    expect(run(21)[0]).not.toEqual(run(22)[0]);
  });

  it('keeps the top pool unchanged and mutates the rest from it', () => {
    const [first, second] = run(21);
    // Fitness was the index, so the pool is the last two cars, best first.
    expect(second.slice(0, 2)).toEqual([first[5], first[4]]);
    for (const brain of second.slice(2)) {
      expect(first).not.toContain(brain);
    }
  });

  it('still varies from run to run without a seed', () => {
    expect(run(null)[0]).not.toEqual(run(null)[0]);
  });
});
