import { Graph } from '../../math/graph/graph.js';
import type { ParseResult } from '../../math/serialization.js';
import { runChunkedGenerator } from '../generation/generationProgress.js';
import { World } from '../world.js';
import { parseWorldInfo } from '../worldSchema.js';

/**
 * Longest stretch a world load keeps the main thread before it lets the
 * browser paint. Longer than generation's 12 ms on purpose: a load sits behind
 * an overlay, and on a page whose simulation is running every yield waits for
 * a frame, so 12 ms slices made the city world take 7.7 s to open instead of
 * about 2.5 s. Still under the 50 ms a task may take before input feels stuck.
 */
export const WORLD_LOAD_SLICE_MS = 40;

/**
 * Worlds built ahead of time by {@link prebuildWorld}, keyed by the data they
 * were built from. `loadWorld` hands each one out once: a `World` is mutable,
 * so two hosts must never share an instance.
 */
const prebuilt = new WeakMap<object, World>();

/**
 * Build the world for `raw` in time slices, so the page stays responsive, and
 * keep it for the next {@link loadWorld} / {@link loadWorldOrEmpty} call with
 * the SAME object — which then returns at once instead of blocking for the
 * seconds a city-sized world takes. `onProgress` gets a `[0, 1]` fraction.
 *
 * Never throws and reports nothing: when `raw` is absent, invalid or fails to
 * build, nothing is kept and the later synchronous load reports the problem
 * exactly as it does without a prebuild. Resolves to whether a world was kept.
 */
export async function prebuildWorld(
  raw: unknown,
  onProgress: (fraction: number) => void = () => {},
): Promise<boolean> {
  if (typeof raw !== 'object' || raw === null) return false;
  const parsed = parseWorldInfo(raw);
  if (!parsed.ok) return false;
  try {
    const world = await runChunkedGenerator(
      World.loadGen(parsed.value),
      onProgress,
      WORLD_LOAD_SLICE_MS,
    );
    prebuilt.set(raw, world);
    return true;
  } catch {
    return false;
  }
}

/** The world prebuilt for `raw`, taken out of the cache; `null` when none. */
function takePrebuilt(raw: unknown): World | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const world = prebuilt.get(raw) ?? null;
  prebuilt.delete(raw);
  return world;
}

/**
 * Build a live {@link World} from untrusted data (a file, `localStorage`, a
 * bundled asset). Never throws: the data is validated first, and a failure
 * while rebuilding geometry is reported the same way.
 */
export function loadWorld(raw: unknown): ParseResult<World> {
  const ready = takePrebuilt(raw);
  if (ready) return { ok: true, value: ready };
  const parsed = parseWorldInfo(raw);
  if (!parsed.ok) return parsed;
  try {
    return { ok: true, value: World.load(parsed.value) };
  } catch (error) {
    console.error(
      'World: failed to build the world from valid-looking data.',
      error,
    );
    return {
      ok: false,
      error: 'the world data is damaged and could not be rebuilt',
    };
  }
}

/** Tell the user a world could not be loaded (console + a dialog). */
function reportWorldLoadFailure(reason: string): void {
  const message =
    `The selected world could not be loaded: ${reason}.\n\n` +
    'An empty world is shown instead. Pick another world, or remove this one ' +
    'in the Store panel on the home page.';
  console.error(message);
  if (typeof alert === 'function') alert(message);
}

/**
 * What every page host uses to open a world: the loaded world, or — when
 * there is none or it cannot be loaded — an empty one, after telling the
 * user why. A bad world must never stop a page from booting.
 */
export function loadWorldOrEmpty(
  raw: unknown,
  report: (reason: string) => void = reportWorldLoadFailure,
): World {
  if (raw === null || raw === undefined) return new World(new Graph());
  const result = loadWorld(raw);
  if (result.ok) return result.value;
  report(result.error);
  return new World(new Graph());
}
