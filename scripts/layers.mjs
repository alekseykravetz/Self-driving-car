/**
 * The ONE canonical layer model for `ts/`.
 *
 * A module may import only its own layer and the layers BELOW it (lower
 * index). There is no bundler, so every import is a real browser request and
 * an upward import drags a page's whole upper layer into a low-level module.
 *
 * Consumers (keep them in step by importing this file, never by copying it):
 *   - eslint.config.mjs  → the `local/layers` rule (editor + CI feedback)
 *   - scripts/check-repo.mjs → fails on a ts/ file that no row classifies
 *
 * Paths are relative to `ts/`, forward slashes, `.ts` extension.
 */

/** Layer names, lowest first. The index is the layer number. */
export const LAYER_NAMES = [
  'math', // 0 — pure math, geometry, graph, OSM parsing
  'base', // 1 — primitive renderers, input utilities, browser storage
  'domain', // 2 — car, world, neural network, audio
  'view', // 3 — viewport, mini-map, 3D camera
  'services', // 4 — store, DOM-free simulation services
  'ui', // 5 — custom elements
  'pages', // 6 — simulators, page hosts, entry points
];

/**
 * Path → layer. First match wins, so the specific rows (page bootstraps and
 * the page host that lives inside a lower directory) come first.
 */
export const CLASSIFY = [
  // Every entry.ts is a page bootstrap, wherever it lives.
  [/(^|\/)entry\.ts$/, 6],
  // The world-editor page host lives inside the world domain directory.
  [/^world\/page\//, 6],

  [/^math\//, 0],
  [/^(rendering|input|storage)\//, 1],
  [/^(neural-network|audio|car|world)\//, 2],
  [/^(viewport|mini-map|camera)\//, 3],
  [/^(store|simulation)\//, 4],
  [/^ui\//, 5],
  [/^(simulator|landing|race|traffic|gallery)\//, 6],
];

/** Layer index of a `ts/`-relative path, or -1 when the file is unlayered. */
export function layerOf(relPath) {
  for (const [pattern, layer] of CLASSIFY) {
    if (pattern.test(relPath)) return layer;
  }
  return -1;
}

/**
 * Tolerated upward imports, each "<importer> -> <imported>". The list is
 * EMPTY and must stay empty: fix the import instead (add a port in the lower
 * layer, move the module, or inject the dependency from the page — the way
 * ts/landing/entry.ts hands <preview-simulator> its engine).
 */
export const ALLOWED_UPWARD = new Set([]);

/**
 * Extra same-layer or downward imports that are forbidden by design.
 * `from` and `to` are tested against `ts/`-relative paths. A `valueOnly`
 * restriction lets a type-only import through (it is erased).
 */
export const RESTRICTIONS = [
  {
    from: /^car\/(?!brain\/carBrainAdapter\.ts$)/,
    to: /^(neural-network|audio)\//,
    why: 'Car code must not import the neural network or audio. Bridge through car/brain/carBrainAdapter.ts and CarCallbacks.',
  },
  {
    from: /^(?!race\/|simulator\/racing\/|car\/controls\/)/,
    to: /^car\/controls\/(cameraControls|phoneControls|markerDetector)\.ts$/,
    why: 'Only the race page builds the phone and webcam controls: every other module reads a ControlSource (car/controls/controlSource.ts), so no other page loads the webcam marker detector.',
  },
  {
    from: /^simulator\/training\/rendering\/simulatorCars\.ts$/,
    to: /^car\/car\.ts$/,
    why: 'simulatorCars.ts is the pure renderer: it walks a SimulatorCarDrawPlan and must not import Car.',
  },
  {
    // Atoms and molecules are already kept out by the tier rule below.
    from: /^ui\/organisms\//,
    to: /^simulation\/genetics\//,
    valueOnly: true,
    why: 'A UI element is a view and must not load the training logic (pool, pool storage, TrainingSession). Take plain data in, report through setXListener, and let the simulator drive the session. A type-only import is fine.',
  },
];

/**
 * Atomic tiers of `ts/ui/`. A file's tier is its folder, and the folder is
 * CHECKED by what the file imports — so "is this a molecule?" has an answer
 * a machine can give:
 *
 *   atoms      import only other atoms.
 *   molecules  import atoms, molecules, and VALUES from the math / base /
 *              domain layers (constants, pure helpers) — never browser
 *              storage, the store, simulation services, the view layer or an
 *              organism. A type-only import is erased, so a molecule may
 *              name a type from any lower layer.
 *   organisms  import anything the layer rule allows.
 *
 * A molecule that needs more is an organism: move the file.
 */
const UI_TIER = /^ui\/(atoms|molecules|organisms)\//;
/** Highest layer a molecule may take a value from (domain). */
const MOLECULE_MAX_VALUE_LAYER = 2;
/**
 * The one molecule that reads storage: the collapsed flag of a toolbar is a
 * view preference with no owner above it. Do not add to this list.
 */
const MOLECULE_STORAGE_EXCEPTION =
  'ui/molecules/collapsibleToolbar.ts -> storage/localStore.ts';

function uiTierViolation(fromRel, toRel, typeOnly) {
  const tier = UI_TIER.exec(fromRel)?.[1];
  if (!tier || tier === 'organisms') return null;
  const toTier = UI_TIER.exec(toRel)?.[1];

  if (tier === 'atoms') {
    if (toTier === 'atoms') return null;
    return (
      `UI tier violation: ${fromRel} is an atom and may import only other ` +
      `atoms (ts/ui/atoms/), not ${toRel}. An atom that needs more is a ` +
      `molecule — move the file. See "UI tiers" in AGENTS.md ` +
      `(source: scripts/layers.mjs).`
    );
  }

  // molecules
  if (toTier === 'atoms' || toTier === 'molecules') return null;
  const moveIt =
    `A molecule that needs it is an organism — move the file to ` +
    `ts/ui/organisms/. See "UI tiers" in AGENTS.md (source: scripts/layers.mjs).`;
  if (toTier === 'organisms') {
    return `UI tier violation: ${fromRel} is a molecule and must not import the organism ${toRel}. ${moveIt}`;
  }
  if (typeOnly) return null;
  if (`${fromRel} -> ${toRel}` === MOLECULE_STORAGE_EXCEPTION) return null;
  const to = layerOf(toRel);
  if (to >= 0 && to <= MOLECULE_MAX_VALUE_LAYER && !/^storage\//.test(toRel)) {
    return null;
  }
  return (
    `UI tier violation: ${fromRel} is a molecule and must not load ${toRel}: ` +
    `a molecule takes values only from atoms, molecules and the math / base / ` +
    `domain layers, and never from browser storage (a type-only import is ` +
    `fine). ${moveIt}`
  );
}

/**
 * Why an import from `fromRel` to `toRel` is not allowed, or null when it is
 * fine. Both paths are `ts/`-relative with a `.ts` extension. `typeOnly` is
 * true for `import type` / `export type` (erased, so no browser request).
 */
export function importViolation(fromRel, toRel, typeOnly = false) {
  for (const r of RESTRICTIONS) {
    if (r.valueOnly && typeOnly) continue;
    if (r.from.test(fromRel) && r.to.test(toRel)) return r.why;
  }
  const from = layerOf(fromRel);
  const to = layerOf(toRel);
  if (from < 0 || to < 0) return null;
  if (to > from) {
    if (ALLOWED_UPWARD.has(`${fromRel} -> ${toRel}`)) return null;
    return (
      `Layer violation: ${fromRel} is layer ${from} (${LAYER_NAMES[from]}) and ` +
      `must not import ${toRel}, layer ${to} (${LAYER_NAMES[to]}). A module may ` +
      `import only its own layer and lower ones — see the layer table in ` +
      `AGENTS.md (source: scripts/layers.mjs). Add a port in the lower layer ` +
      `or wire the dependency from the page host instead.`
    );
  }
  return uiTierViolation(fromRel, toRel, typeOnly);
}
