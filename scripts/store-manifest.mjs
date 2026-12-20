/**
 * store/manifest.json — the list of bundled worlds and cars, with enough
 * about each world for a page to LIST it without downloading it:
 *
 *   { "file": "circle.world", "bytes": 15701, "roads": 24,
 *     "hasStart": true, "hasTarget": false }
 *
 * A page fetches a world body only when that world is used
 * (ts/store/storeManager.ts), so this file must describe the files as they
 * are. After adding, removing or editing a bundled world or car:
 *
 *   npm run store:manifest
 *
 * `npm run check:repo` fails while the manifest and the files disagree.
 * The order of the existing entries is kept (the first world is the default
 * selection); a new file is appended, a deleted one is dropped.
 */
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

/** What the manifest says about one `.world` file. */
export function describeWorldFile(root, file) {
  const path = join(root, 'store', 'world', file);
  const world = JSON.parse(readFileSync(path, 'utf8'));
  const markings = Array.isArray(world.markings) ? world.markings : [];
  const segments = world.graph?.segments;
  return {
    file,
    bytes: statSync(path).size,
    roads: Array.isArray(segments) ? segments.length : 0,
    hasStart: markings.some((m) => m?.type === 'start'),
    hasTarget: markings.some((m) => m?.type === 'target'),
  };
}

const fileOf = (entry) => (typeof entry === 'string' ? entry : entry?.file);

/** Existing order first, then files the manifest does not list yet. */
function ordered(listed, onDisk) {
  const present = new Set(onDisk);
  const kept = listed.filter((f) => present.has(f));
  const known = new Set(kept);
  return [...kept, ...onDisk.filter((f) => !known.has(f)).sort()];
}

const filesIn = (root, dir, ext) =>
  existsSync(join(root, 'store', dir))
    ? readdirSync(join(root, 'store', dir)).filter((f) => f.endsWith(ext))
    : [];

/** The manifest the files under `store/` call for. */
export function buildStoreManifest(root = ROOT) {
  const path = join(root, 'store', 'manifest.json');
  const current = existsSync(path)
    ? JSON.parse(readFileSync(path, 'utf8'))
    : {};
  const listedWorlds = (current.worlds ?? []).map(fileOf).filter(Boolean);
  const listedCars = (current.cars ?? []).filter((c) => typeof c === 'string');

  return {
    worlds: ordered(listedWorlds, filesIn(root, 'world', '.world')).map((f) =>
      describeWorldFile(root, f),
    ),
    cars: ordered(listedCars, filesIn(root, 'car', '.car')),
  };
}

/** The file's text, in the shape Prettier leaves it. */
export function formatStoreManifest(manifest) {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/** Differences between the committed manifest and the files, as messages. */
export function storeManifestProblems(root = ROOT) {
  const path = join(root, 'store', 'manifest.json');
  if (!existsSync(path)) return ['store/manifest.json is missing'];
  const committed = JSON.parse(readFileSync(path, 'utf8'));
  const expected = buildStoreManifest(root);
  const problems = [];

  const committedWorlds = new Map(
    (committed.worlds ?? []).map((w) => [fileOf(w), w]),
  );
  for (const world of expected.worlds) {
    const have = committedWorlds.get(world.file);
    if (have === undefined) {
      problems.push(`store/world/${world.file} is not in the manifest`);
    } else if (JSON.stringify(have) !== JSON.stringify(world)) {
      problems.push(
        `store/world/${world.file}: manifest says ${JSON.stringify(have)}, ` +
          `the file is ${JSON.stringify(world)}`,
      );
    }
  }
  const expectedWorlds = new Set(expected.worlds.map((w) => w.file));
  for (const file of committedWorlds.keys()) {
    if (!expectedWorlds.has(file)) {
      problems.push(`manifest lists store/world/${file}, which does not exist`);
    }
  }

  const committedCars = new Set(committed.cars ?? []);
  for (const car of expected.cars) {
    if (!committedCars.has(car)) {
      problems.push(`store/car/${car} is not in the manifest`);
    }
  }
  for (const car of committedCars) {
    if (!expected.cars.includes(car)) {
      problems.push(`manifest lists store/car/${car}, which does not exist`);
    }
  }
  return problems;
}

const runDirectly =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (runDirectly) {
  const manifest = buildStoreManifest();
  writeFileSync(
    join(ROOT, 'store', 'manifest.json'),
    formatStoreManifest(manifest),
  );
  console.log(
    `store/manifest.json: ${manifest.worlds.length} worlds, ` +
      `${manifest.cars.length} cars`,
  );
}
