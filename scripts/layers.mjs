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
 * Path → layer. First match wins, so the specific rows (page hosts and
 * DOM-free services that live inside a lower/higher directory) come first.
 */
export const CLASSIFY = [
  // Every entry.ts is a page bootstrap, wherever it lives.
  [/(^|\/)entry\.ts$/, 6],
  // The world-editor page host lives inside the world domain directory.
  [/^world\/page\//, 6],
  // DOM-free simulation services that live inside the simulator directory.
  [/^simulator\/training\/genetics\//, 4],
  [/^simulator\/(spatialGridUtils|trafficControlUtils|types)\.ts$/, 4],

  [/^math\//, 0],
  [/^(rendering|input|storage)\//, 1],
  [/^(neural-network|audio|car|world)\//, 2],
  [/^(viewport|mini-map|camera)\//, 3],
  [/^store\//, 4],
  [/^ui\//, 5],
  [/^(simulator|landing|race|traffic)\//, 6],
];

/** Layer index of a `ts/`-relative path, or -1 when the file is unlayered. */
export function layerOf(relPath) {
  for (const [pattern, layer] of CLASSIFY) {
    if (pattern.test(relPath)) return layer;
  }
  return -1;
}

/**
 * Upward imports that exist today and are tolerated until fixed. Each entry
 * is "<importer> -> <imported>". Do not add to this list: fix the import (add
 * a port, move the module, or inject the dependency from the page).
 */
export const ALLOWED_UPWARD = new Set([
  // <preview-simulator> constructs the landing page's engine itself. Target:
  // ts/landing/entry.ts injects the engine (review roadmap item 25).
  'ui/organisms/previewSimulator.ts -> landing/previewSimulatorEngine.ts',
]);

/**
 * Extra same-layer or downward imports that are forbidden by design.
 * `from` and `to` are tested against `ts/`-relative paths.
 */
export const RESTRICTIONS = [
  {
    from: /^car\/(?!brain\/carBrainAdapter\.ts$)/,
    to: /^(neural-network|audio)\//,
    why: 'Car code must not import the neural network or audio. Bridge through car/brain/carBrainAdapter.ts and CarCallbacks.',
  },
  {
    from: /^simulator\/training\/rendering\/simulatorCars\.ts$/,
    to: /^car\/car\.ts$/,
    why: 'simulatorCars.ts is the pure renderer: it walks a SimulatorCarDrawPlan and must not import Car.',
  },
];

/**
 * Why an import from `fromRel` to `toRel` is not allowed, or null when it is
 * fine. Both paths are `ts/`-relative with a `.ts` extension.
 */
export function importViolation(fromRel, toRel) {
  for (const r of RESTRICTIONS) {
    if (r.from.test(fromRel) && r.to.test(toRel)) return r.why;
  }
  const from = layerOf(fromRel);
  const to = layerOf(toRel);
  if (from < 0 || to < 0 || to <= from) return null;
  if (ALLOWED_UPWARD.has(`${fromRel} -> ${toRel}`)) return null;
  return (
    `Layer violation: ${fromRel} is layer ${from} (${LAYER_NAMES[from]}) and ` +
    `must not import ${toRel}, layer ${to} (${LAYER_NAMES[to]}). A module may ` +
    `import only its own layer and lower ones — see the layer table in ` +
    `AGENTS.md (source: scripts/layers.mjs). Add a port in the lower layer ` +
    `or wire the dependency from the page host instead.`
  );
}
