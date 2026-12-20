import type { CarInfo } from '../../car/car.js';
import type { Car } from '../../car/car.js';
import { safeJsonParse } from '../../math/serialization.js';
import { DEFAULT_CAR_CONFIG } from '../../car/config.js';
import {
  LEGACY_LS_KEYS,
  LS_KEYS,
  readJson,
  readString,
  remove,
  writeJson,
} from '../../storage/localStore.js';
import type { Brain } from '../../car/brain/carBrainAdapter.js';

function removeLegacyPoolKeys(): void {
  remove(LEGACY_LS_KEYS.bestBrain);
  remove(LEGACY_LS_KEYS.bestBrains);
  remove(LEGACY_LS_KEYS.bestCarInfo);
}

/** The stored pool exactly as saved, or `null` — no legacy migration. */
export function readStoredPool(): CarInfo[] | null {
  return readJson<CarInfo[]>(LS_KEYS.bestPool);
}

export function loadPoolFromStorage(fallbackConfig?: CarInfo): CarInfo[] {
  const storedPool = readJson<CarInfo[]>(LS_KEYS.bestPool);
  if (storedPool) {
    return storedPool;
  }

  const legacyBrains = readString(LEGACY_LS_KEYS.bestBrains);
  const legacyBrain = readString(LEGACY_LS_KEYS.bestBrain);
  const legacyConfig = readString(LEGACY_LS_KEYS.bestCarInfo);

  if (legacyBrains || legacyBrain) {
    let brains: Brain[] = [];
    if (legacyBrains) {
      brains = safeJsonParse<Brain[]>(legacyBrains) ?? [];
    } else if (legacyBrain) {
      const brain = safeJsonParse<Brain>(legacyBrain);
      brains = brain ? [brain] : [];
    }

    const baseConfig: CarInfo = safeJsonParse<CarInfo>(legacyConfig) ??
      fallbackConfig ?? {
        ...DEFAULT_CAR_CONFIG,
        sensor: { ...DEFAULT_CAR_CONFIG.sensor },
      };

    const pool: CarInfo[] = brains.map((brain) => ({
      ...baseConfig,
      sensor: { ...baseConfig.sensor },
      brain,
    }));

    // Drop the legacy keys only once the unified pool is really stored.
    if (writeJson(LS_KEYS.bestPool, pool)) {
      removeLegacyPoolKeys();
      console.info('Migrated legacy storage to unified bestPool.');
    }
    return pool;
  }

  return [];
}

/**
 * Persist the best pool. Returns true when it was written; false when there
 * was nothing to save or the browser refused the write (quota exceeded or
 * storage blocked) — a failed write must not throw into the caller.
 */
export function savePoolToStorage(pool: CarInfo[]): boolean {
  if (pool.length === 0) {
    console.warn('Could not save: no cars with brains found.');
    return false;
  }
  if (!writeJson(LS_KEYS.bestPool, pool)) {
    console.warn('Could not save the pool to localStorage.');
    return false;
  }
  console.info(`Saved top ${pool.length} car(s) to localStorage.`);
  return true;
}

export function discardStoredPool(): void {
  remove(LS_KEYS.bestPool);
  removeLegacyPoolKeys();
  console.info('Stored pool discarded from localStorage.');
}

export function loadRaceCars(): CarInfo[] {
  return readJson<CarInfo[]>(LS_KEYS.raceCars) ?? [];
}

export function saveRaceCars(cars: CarInfo[]): void {
  if (cars.length > 0) {
    if (writeJson(LS_KEYS.raceCars, cars)) {
      console.info(`Saved ${cars.length} race car(s) to localStorage.`);
    } else {
      console.warn('Could not save the race cars to localStorage.');
    }
  } else {
    remove(LS_KEYS.raceCars);
  }
}

export function downloadCarFiles(
  selectedCars: { car: Car; poolPosition: number }[],
): void {
  if (selectedCars.length === 0) return;

  const now = new Date();
  const dateStr =
    String(now.getFullYear()) +
    String(now.getMonth() + 1).padStart(2, '0') +
    String(now.getDate()).padStart(2, '0') +
    String(now.getHours()).padStart(2, '0') +
    String(now.getMinutes()).padStart(2, '0');

  for (const { car, poolPosition } of selectedCars) {
    const carInfo: CarInfo = car.toInfo();

    const fileName =
      `${dateStr}_p${poolPosition + 1}` +
      `_${carInfo.width}x${carInfo.height}` +
      `_s${carInfo.maxSpeed}` +
      `_rc${carInfo.sensor.rayCount}` +
      `_rl${carInfo.sensor.rayLength}.car`;

    const json = JSON.stringify(carInfo, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  }
  console.info(`Downloaded ${selectedCars.length} car file(s).`);
}
