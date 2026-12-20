import type { Car, CarInfo } from '../../car/car.js';
import type { RandomSource } from '../../math/utils.js';
import {
  applyPoolToCars,
  createCarsForTraining,
  getSortedAICars,
  getTopAICars,
} from './poolManager.js';
import {
  discardStoredPool,
  loadPoolFromStorage,
  readStoredPool,
  savePoolToStorage,
} from './storageManager.js';

/** The four numbers of the "Training Params" section. */
export interface TrainingSettings {
  carCount: number;
  poolSize: number;
  mutationRate: number;
  idleRange: number;
}

export const DEFAULT_TRAINING_SETTINGS: Readonly<TrainingSettings> = {
  carCount: 100,
  poolSize: 5,
  mutationRate: 0.1,
  idleRange: 1000,
};

export interface TrainingStartInfo {
  x: number;
  y: number;
  angle: number;
}

export interface TrainingSessionOptions {
  /** Fitness of one car; the mode decides what "far" means. */
  evaluateFitness: (car: Car) => number;
  /** Where a new generation spawns. */
  getStartInfo: () => TrainingStartInfo;
  /** Called after every new population, before the next step. */
  onCarsCreated?: (cars: Car[]) => void;
  settings: TrainingSettings;
  carConfig: CarInfo;
  /**
   * Source of the run's randomness: initial brains, crossover and mutation.
   * Default `Math.random`; a seeded stream makes the generations repeatable.
   */
  rng?: RandomSource;
}

/** One row of the pool table: plain data, no `Car`. */
export interface TrainingPoolRow {
  name: string;
  speed: number;
  fitness: number;
}

export interface TrainingSaveResult {
  /** The pool was not empty and the browser refused to store it. */
  persistFailed: boolean;
  /** The selected pool cars, for the caller to download as `.car` files. */
  selected: { car: Car; poolPosition: number }[];
}

/**
 * What the car-config form and the pool-size input start from: the stored
 * pool when there is one, else the first selected store car, else nothing
 * (`null` = leave the form as it is). Reading the pool also migrates the
 * legacy storage keys, as it always did on entry.
 */
export function resolveInitialTrainingConfig(
  currentCarConfig: CarInfo,
  activeCars: CarInfo[],
): { carConfig: CarInfo | null; poolSize: number | null } {
  const pool = loadPoolFromStorage(currentCarConfig);
  if (pool.length > 0) return { carConfig: pool[0], poolSize: pool.length };
  if (activeCars.length > 0)
    return { carConfig: activeCars[0], poolSize: null };
  return { carConfig: null, poolSize: null };
}

/**
 * One training run: the population, the best pool, the generation counter and
 * the genetic step. DOM-free — the training panel is a view over it, and the
 * simulator pushes the panel's settings in as plain objects.
 */
export class TrainingSession {
  #evaluateFitness: (car: Car) => number;
  #getStartInfo: () => TrainingStartInfo;
  #onCarsCreated: (cars: Car[]) => void;

  #settings: TrainingSettings;
  #rng: RandomSource | undefined;
  #carConfig: CarInfo;

  #iteration = 0;
  #maxDistancePassed = 0;
  #cars: Car[] = [];
  #bestCar: Car | null = null;
  #bestPool: Car[] = [];
  #prevPoolCars: Car[] = [];

  /** Freeze cars that fell more than `settings.idleRange` behind the best. */
  idleEnabled = false;

  // The stored pool is read once and kept until this session changes it.
  #storedPool: CarInfo[] | null = null;
  #storedPoolValid = false;

  constructor(options: TrainingSessionOptions) {
    this.#evaluateFitness = options.evaluateFitness;
    this.#getStartInfo = options.getStartInfo;
    this.#onCarsCreated = options.onCarsCreated ?? (() => {});
    this.#settings = { ...options.settings };
    this.#carConfig = options.carConfig;
    this.#rng = options.rng;
  }

  // ── State (read-only from outside) ───────────────────

  get iteration(): number {
    return this.#iteration;
  }

  get maxDistancePassed(): number {
    return this.#maxDistancePassed;
  }

  /** The KEYS car first, then the AI population. */
  get cars(): Car[] {
    return this.#cars;
  }

  get bestCar(): Car | null {
    return this.#bestCar;
  }

  /** The current top `poolSize` AI cars, best first. */
  get bestPool(): Car[] {
    return this.#bestPool;
  }

  /** The cars of this generation that inherited a pool brain unchanged. */
  get prevPoolCars(): Car[] {
    return this.#prevPoolCars;
  }

  get settings(): Readonly<TrainingSettings> {
    return this.#settings;
  }

  get carConfig(): CarInfo {
    return this.#carConfig;
  }

  // ── Settings ─────────────────────────────────────────

  setSettings(settings: TrainingSettings): void {
    this.#settings = { ...settings };
  }

  setCarConfig(carConfig: CarInfo): void {
    this.#carConfig = carConfig;
  }

  // ── Generations ──────────────────────────────────────

  /** Next generation from the current top pool. */
  nextGeneration(): void {
    this.#iteration++;
    this.#maxDistancePassed = 0;
    this.#createCarsWithPool(this.#topCarInfoPool());
  }

  /** Back to generation 0, seeded from the stored pool when there is one. */
  newTraining(): void {
    this.#iteration = 0;
    this.#maxDistancePassed = 0;
    this.#createCarsWithPool([]);
  }

  /** A first population without touching the counters. */
  initializeCars(): void {
    this.#createCarsWithPool([]);
  }

  #topCarInfoPool(): CarInfo[] {
    return getSortedAICars(this.#cars, this.#evaluateFitness)
      .slice(0, this.#settings.poolSize)
      .map((c: Car) => c.toInfo());
  }

  #createCarsWithPool(pool: CarInfo[]): void {
    const settings = this.#settings;
    const config = this.#carConfig;
    const start = this.#getStartInfo();
    const aiCars = createCarsForTraining(
      settings.carCount,
      'AI',
      config,
      start,
      this.#rng,
    );
    const keysCar = createCarsForTraining(1, 'KEYS', config, start, this.#rng);
    this.#cars = [...keysCar, ...aiCars];
    this.#bestCar = this.#cars[0];
    this.#bestPool = [];

    // Apply pool brains (from current generation or loaded from storage)
    const effectivePool =
      pool.length > 0 ? pool : loadPoolFromStorage(this.#carConfig);
    applyPoolToCars(
      this.#cars,
      effectivePool,
      settings.mutationRate,
      this.#rng,
    );

    // Track cars that inherited prev pool brains (first N AI cars)
    const poolCount = effectivePool.length;
    this.#prevPoolCars =
      poolCount > 0
        ? this.#cars.filter((c) => c.type !== 'KEYS').slice(0, poolCount)
        : [];
    // Label prev pool cars with their inherited rank
    for (let i = 0; i < this.#prevPoolCars.length; i++) {
      this.#prevPoolCars[i].name = String(i + 1);
    }

    this.#onCarsCreated(this.#cars);

    console.info(
      `Generation ${this.#iteration} started with ${settings.carCount} cars.`,
    );
  }

  // ── Per-step bookkeeping ─────────────────────────────

  updateDistance(currentDist: number): void {
    if (currentDist > this.#maxDistancePassed) {
      this.#maxDistancePassed = currentDist;
    }
  }

  /**
   * Re-select the top `poolSize` cars (a partial selection, not a sort of the
   * whole population) and the best car.
   */
  updateBestCarAndPool(): void {
    this.#bestPool = getTopAICars(
      this.#cars,
      this.#evaluateFitness,
      this.#settings.poolSize,
    );
    // With no AI cars (car count 0) fall back to the first car — the KEYS car,
    // as `#createCarsWithPool` does — so the simulator still updates, tracks
    // and draws the keyboard-driven car instead of bailing on a null best car.
    this.#bestCar = this.#bestPool[0] ?? this.#cars[0] ?? null;
  }

  /** The best pool as table rows. */
  poolRows(): TrainingPoolRow[] {
    return this.#bestPool.map((car) => ({
      name: car.name ?? '',
      speed: car.speed,
      fitness: this.#evaluateFitness(car),
    }));
  }

  // ── Stored pool ──────────────────────────────────────

  /** The pool in browser storage, or `null` when nothing is saved. */
  storedPool(): CarInfo[] | null {
    if (!this.#storedPoolValid) {
      this.#storedPool = readStoredPool();
      this.#storedPoolValid = true;
    }
    return this.#storedPool;
  }

  /**
   * Store the current top pool and report which of the selected pool rows
   * the caller should download. An empty pool stores nothing.
   */
  save(selectedPoolIndices: Iterable<number> = []): TrainingSaveResult {
    const topCars = getSortedAICars(this.#cars, this.#evaluateFitness).slice(
      0,
      this.#settings.poolSize,
    );
    const pool: CarInfo[] = topCars.map((c: Car) => c.toInfo());
    const persistFailed = pool.length > 0 && !savePoolToStorage(pool);
    this.#storedPoolValid = false;

    const selected = [...selectedPoolIndices]
      .sort((a, b) => a - b)
      .filter((idx) => idx < topCars.length)
      .map((idx) => ({ car: topCars[idx], poolPosition: idx }));

    return { persistFailed, selected };
  }

  /** Replace the stored pool (the init dialog's "selected cars" source). */
  storePool(pool: CarInfo[]): boolean {
    const stored = savePoolToStorage(pool);
    this.#storedPoolValid = false;
    return stored;
  }

  /** Delete the stored pool. */
  discardPool(): void {
    discardStoredPool();
    this.#storedPoolValid = false;
  }
}
