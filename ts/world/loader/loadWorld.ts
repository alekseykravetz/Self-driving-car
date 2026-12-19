import { Graph } from '../../math/graph/graph.js';
import type { ParseResult } from '../../math/serialization.js';
import { World } from '../world.js';
import { parseWorldInfo } from '../worldSchema.js';

/**
 * Build a live {@link World} from untrusted data (a file, `localStorage`, a
 * bundled asset). Never throws: the data is validated first, and a failure
 * while rebuilding geometry is reported the same way.
 */
export function loadWorld(raw: unknown): ParseResult<World> {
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
