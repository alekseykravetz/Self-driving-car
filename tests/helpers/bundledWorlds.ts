import { readSource } from '../../scripts/sources.mjs';

/**
 * The file names of all worlds in the store. `npm run check:repo` keeps the
 * manifest equal to the folder.
 */
export const BUNDLED_WORLDS: readonly string[] = (
  JSON.parse(readSource('store/manifest.json')) as {
    worlds: { file: string }[];
  }
).worlds.map(({ file }) => file);

/**
 * One of them as text. Read them one at a time: the cities together are far
 * over 100 MB, and `import.meta.glob` keeps all of them in memory.
 */
export const readBundledWorld = (file: string): string =>
  readSource(`store/world/${file}`);
