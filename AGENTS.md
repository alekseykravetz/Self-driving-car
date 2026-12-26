# AGENTS.md — Self-Driving Car Simulator

Rules only, one line each, each ending with what enforces it: `[tsc]`, `[lint]`, `[check]` (`scripts/check-repo.mjs`), `[test: file]` or `[review]` (nothing but a reader). Fix the code; never weaken a check. Reasoning, names and history live in `docs/` — see the doc map at the end. This file is capped at 150 lines `[check]`: a new rule is one tagged line here and its explanation goes in the matching doc.

## Agent behavior

- **Just do it.** Direct commands like "run npm test" execute immediately: no confirmation, no interview, no permission-asking — all tools and commands are pre-approved for this project.
- **Act first, clarify only if stuck.** The planning interview is only for open-ended features that genuinely need disambiguation.
- **Be concise.** Report results in 1-3 sentences. Don't narrate what you're about to do.

## Commands and the gate

**`npm run check` is the definition of done** — the gate CI runs: format check, lint with zero warnings, both type-checks, repo invariants, unit tests, browser tests. Without a downloaded Playwright Chromium: `PW_CHANNEL=chrome npm run check`.

| Command                                              | Purpose                                                                                                                                                     |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm start`                                          | Dev: `tsc --watch`, static server on :9090, format + lint on save                                                                                           |
| `npm run fix:all`                                    | Prettier + ESLint auto-fix — run before every commit                                                                                                        |
| `npm run check`                                      | The gate; its parts: `format:check`, `lint:check`, `typecheck`, `check:repo`, `test`, `test:e2e`                                                            |
| `npm test` / `npm run test:fast`                     | Unit tests: all / only those of changed files; `npm run test:coverage` adds coverage (floors in `vitest.config.ts` only rise)                               |
| `npm run test:visual` / `npm run test:visual:update` | Playwright screenshots (not part of the gate) / re-record the baselines                                                                                     |
| `npm run rebuild`                                    | Delete `js/` and recompile — clears `.js` files orphaned by a rename                                                                                        |
| `npm run store:manifest`                             | Rewrite `store/manifest.json` after adding or editing a bundled world or car; `npm run import:city` makes a world of a city of Israel (`docs/OSMImport.md`) |

## Fixed constraints

- No runtime dependencies and no bundler: NN, physics, geometry and rendering are hand-rolled; do not add npm packages. `[review]`
- Canvas 2D only (no WebGL, no Three.js), static hosting. `[review]`
- `ts/` is the source of truth; never edit `js/`. `[review]`
- ES modules with `module: "nodenext"`: import paths end in `.js`, no bare specifiers. `[tsc]` `[lint]`
- Every existing `.world` / `.car` file and stored value keeps loading: to change the world format bump `WORLD_SCHEMA_VERSION` and APPEND a step to `WORLD_MIGRATIONS`; never edit a step; refuse a newer version. `[test: tests/unit/world/worldSchema.test.ts]`

## Layers

A module imports only its own layer and lower ones. `scripts/layers.mjs` is the single source and this table mirrors it: a new top-level directory is added to `CLASSIFY`, and `ALLOWED_UPWARD` is empty and stays empty — add a port in the lower layer and inject the implementation from the page. The one sanctioned exception: `ts/world/page/` is page code inside the world directory. `[lint]` `[check]`

| #   | Layer    | Directories under `ts/`                                                                                  |
| --- | -------- | -------------------------------------------------------------------------------------------------------- |
| 0   | math     | `math/`                                                                                                  |
| 1   | base     | `rendering/`, `input/`, `storage/`                                                                       |
| 2   | domain   | `neural-network/`, `audio/`, `car/`, `world/` (except `world/page/`)                                     |
| 3   | view     | `viewport/`, `mini-map/`, `camera/`                                                                      |
| 4   | services | `store/`, `simulation/` (DOM-free: genetics, grids, shared types)                                        |
| 5   | ui       | `ui/`                                                                                                    |
| 6   | pages    | `simulator/`, `landing/`, `race/`, `traffic/`, `rush-hour/`, `gallery/`, `world/page/`, every `entry.ts` |

- **UI tiers** (a `ts/ui/` file's tier is its folder): atoms import atoms; molecules import atoms, molecules and VALUES from math / base / domain; organisms import anything the layer rule allows. A molecule that needs more moves to `organisms/`. `[lint]` `[test: tests/unit/scripts/layers.test.ts]`

## Rules

- **Imports and structure**
  - `import type` for anything used only as a type; `import { type X }` alone is banned (it still emits an import). `[lint]` `[tsc]`
  - No side-effect import outside a page `entry.ts`; there, only `appIcon.js`, `tooltip.js` and an element the HTML declares but no code uses, each with a comment. `[lint]`
  - No runtime import cycles (type-only cycles are fine). `[check]`
  - `#` private fields, never the TypeScript `private` keyword `[lint]`; compiler: `noImplicitOverride`, `noUnusedParameters` (prefix `_`), `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noEmitOnError`, `types: []`; tests are type-checked by `tsconfig.test.json`. `[tsc]`
  - DOM-free logic shared by simulators goes in `ts/simulation/` (`ts/simulator/` is page code); shared domain types go in a domain types file (`ts/simulation/types.ts`, `ts/world/types.ts`), never in a UI file. `[lint]`
  - A `*Template.ts` sits beside the element that uses it; no `templates/` folder under a domain directory. `[review]`
- **Car and simulation boundaries**
  - `ts/car/` never imports `neural-network/` or `audio/`: bridge through `ts/car/brain/carBrainAdapter.ts` and `car.setCallbacks(...)`; `Brain` is the adapter's alias of the network, so no consumer casts. `[lint]`
  - Renderers take plain data: a car is drawn with `drawCar(ctx, car.toDrawData(), options)` (one shared `CarRenderer`; `Car` has no `draw`); `ts/rendering/sensorRenderer.ts` imports nothing from `car/`; `ts/simulator/training/rendering/simulatorCars.ts` walks a plan and never imports `Car`. `[lint]`
  - `Car` reads a `ControlSource` and names no phone or webcam class (the race page builds those); `Sensor` holds no `Car` (it receives `(x, y, angle, polygons)`); `CarPhysics.update(state, controls)` is stateless; constants live in `ts/car/config.ts`. `[test: tests/unit/car/controls/controlSource.test.ts]` `[review]`
  - Simulation time advances in `update()`, never in `draw()`: every host calls `world.update()` exactly once per step, before the cars. `[test: tests/unit/world/world.test.ts]`
  - Simulation randomness (brains, mutation, crossover, traffic rows, tree placement) comes from an injected `RandomSource` that defaults to `Math.random`; never a bare `Math.random()` there. `[test: tests/unit/simulation/randomSource.test.ts]`
  - Training state lives in `TrainingSession`; `<training-panel>` is its view and an organism never value-imports `ts/simulation/genetics/`. `[lint]` `[test: tests/unit/simulation/genetics/trainingSession.test.ts]`
  - Only `ts/rendering/frameLoop.ts` schedules animation frames (exceptions: `ts/car/controls/cameraControls.ts`, `ts/landing/landingPreview.ts`); a blocking modal holds the simulation with the shell's `setModalOpen`; a page a human drives (race, human training) calls `useRealTimePacing()`. `[lint]`
  - A simulator opens a world with the shell's `openWorldView(...)` — never `new Viewport` / `new MiniMap` / `new Camera`; `createWorldView` builds and disposes the three together; a canvas has the CSS size of its bitmap, or clicks miss. `[test: tests/unit/viewport/worldView.test.ts]` `[test: tests/e2e/canvas-pointer.spec.ts]`
  - World-editor tools (`ts/world/editors/`) depend on ports only; `ts/world/page/worldEditorPage.ts` alone builds views and UI and touches the store. `[lint]`
  - Explicit save format: `static load(info)` + `toJSON()`, nothing live reaches `JSON.stringify`; a new persisted field goes in the serializer AND the loader. `[test: tests/unit/world/worldSerialization.test.ts]`
  - Segment metadata is driven by one list, `SEGMENT_METADATA_KINDS` (`ts/math/primitives/segment.ts`): declare a new field on `SegmentRoadMetadata`, on `Segment` and in that list. `[tsc]`
- **Performance**
  - Nothing that runs every frame scans the world: ask `world.queryVisible(kind, rect)` / `world.queryNear(kind, x, y, radius)`. `[test: tests/unit/benchmark/complexity.test.ts]`
  - One visible rectangle per frame: a host calls `viewport.getVisibleBounds()` once and culls the world, cars (`carCullBounds`), heatmap and editor overlays with it. `[review]`
  - Graph-derived caches are keyed by `World.graphRevision` — no `Graph.hash()` in a draw; code that edits a graph outside the world editor calls `world.markGraphChanged()`. `[test: tests/unit/world/worldGraphRevision.test.ts]`
  - Per-import routines stay near-linear (4× the roads → at most ~8× the pairwise calls): no all-pairs `Point.equals` / `Segment.includes` scan; use an `"x,y"` map or a `CellIndex` grid. `[test: tests/unit/benchmark/complexity.test.ts]`
  - Long work is time-sliced with `runChunkedGenerator` behind `<generation-progress>`; the sync variants drain the same generators, so the output is identical. A simulator page builds its world with `host.prebuildActiveWorld()` and switches with the shell's `switchWorld(...)`. `[test: tests/e2e/world-loading.spec.ts]`
- **Custom elements** (golden file `ts/ui/organisms/trafficPanel.ts`)
  - Every custom element lives in `ts/ui/`; it renders once, in `connectedCallback`, behind `#rendered`, and its constructor writes nothing to the element. `[lint]` `[test: tests/unit/panels/customElements.test.ts]`
  - Outward API is `setXListener(cb)` (no `set onX`, no `setOnX`), inward API is plain methods taking data; anything registered outside the element's subtree is added in `connectedCallback` and removed in `disconnectedCallback`. `[test: tests/unit/panels/customElements.test.ts]`
  - Page lookups use `requireElement` / `optionalElement` / `requireById` (`ts/ui/atoms/dom.ts`) with the class as a VALUE import; no `querySelector(...) as X` with `import type`, no ambient `declare const` for an id. `[lint]`
  - Every `entry.ts` is `void bootPage(async () => { … })`; a start-up throw shows a banner through `showPageError`. `[test: tests/e2e/boot-smoke.spec.ts]`
  - Markup from data only through `setHtml(el, html\`…\`)` (`ts/ui/atoms/html.ts`): no `innerHTML`outside`ts/ui/`, no hand-built markup inside it. `[lint]`
  - One car-config form, `ts/ui/molecules/carConfigForm.ts`; every number goes through `readNumInput`. `[review]`
- **Input**
  - Keys are routed by `KeyboardManager` (`setBindings`; a modal or editor tool uses `pushBindings` / `popBindings`); no raw `keydown` / `keyup` listener outside `ts/car/controls/controls.ts`, `ts/ui/atoms/tooltip.ts`, `ts/landing/landingPreview.ts`. `[lint]`
  - Touch and pen go through `PointerGestures` (`ts/input/pointerGestures.ts`); no raw `touch*` listener outside `ts/car/controls/phoneControls.ts`. `[lint]`
- **CSS** (Atomic Design: `styles/atoms/`, `styles/molecules/`, `styles/organisms/`, `styles/templates/`, `styles/pages/`)
  - No raw colour outside `styles/tokens.css`; spacing, font sizes and radii use `var(--space-*)`, `var(--text-*)`, `var(--radius-*)`; no selector defined in two stylesheets; no `#id` selector in atoms or molecules. Existing font-size, duplicate and `#id` debts are frozen in `scripts/check-repo.baseline.json`: a new one fails, and after fixing one run `npm run check:repo -- --update-baseline`. `[check]`
  - Each page has `<meta charset>` first, the preload of the self-hosted UI font (`assets/fonts/`, `@font-face` only in `styles/tokens.css`) and no `<link>` to another origin, exactly one module entry whose `ts/` source exists, and links `styles/index.css`, one template and (optionally) `styles/pages/_mobile.css`, in that order; every stylesheet is in exactly one cascade layer named after its folder (`scripts/css-layers.mjs`) — override with a later layer, never with specificity or `!important`; the app pages have one phone breakpoint, `PHONE_MAX_WIDTH` (`ts/ui/atoms/breakpoint.ts`). `[check]` `[test: tests/unit/scripts/cssLayers.test.ts]` `[test: tests/unit/panels/breakpoint.test.ts]`
- **Persistence**
  - `localStorage` only through `ts/storage/localStore.ts` (`LS_KEYS`): reads never throw, writes return `false` when refused. `[lint]`
  - `.world` / `.car` data is validated at every ingress by `parseWorldInfo` / `parseCarInfo`; a page host loads with `loadWorldOrEmpty`, never `World.load` on stored data. `[review]`
  - Bundled worlds are listed from `store/manifest.json` and fetched on use; an app entry starts with `StoreManager.initWithActiveWorld()`. `[check]` `[test: tests/e2e/store-lazy.spec.ts]`
- **Tests**
  - Never delete, skip or weaken a test; new behaviour comes with one; unit tests are deterministic (seed the PRNG) and need no browser; a test constructs an element with `new Class()` or asserts `instanceof Class` `[review]`; a test reads `ts/` sources with `readTsSources` (`scripts/sources.mjs`), never `import.meta.glob`. `[lint]`

## Gotchas

- Car angle: 0 = facing up, positive = clockwise. Sensor readings are `1 - offset` before they reach the network.
- Inference uses a binary step; `ImitationTrainer` (human-backprop only) trains full-scale weights and writes them back divided per neuron into `[-1, 1]` — never clamp them. A key is learned with the sensors of 8 frames earlier (reaction time).
- Traffic state as a brain input (`encodeTrafficState`): red = 1, yellow = 0.5, green / off / absent = 0. Lights are `'off'` until the first step.
- Brain input size is `stateAware ? rayCount * 2 + 1 : rayCount + 1`; `Car.load()` drops a brain that does not fit.
- `Polygon.union()` is fragile; `unionGen` must return the same segments in the same order.
- `world.markings` is shared with `TrafficLights` by reference: push in place, never reassign.
- A marking's `directionVector` is the true travel direction; convert only with `ts/math/direction.ts` — no 180° flips.
- 3D uses the painter's algorithm: the order of the builders in `Camera#getPolygons()` is load-bearing.
- `StaticIndex.queryRect` keeps list order, and draw order depends on it (tier-sorted asphalt). An index rebuilds when its array's identity, length, first or last item changes.
- Every building-generation entry point skips when `world.buildingSource === 'osm'` — road edits must not wipe real footprints (`tests/unit/world/generation/worldGenerator.test.ts`).
- An Overpass filter must end with `out body;` — `out skel;` strips the node tags the markings come from.
- `Controls.frozen` (autopilot): the brain writes the effective controls while `Controls.humanControls` still tracks the raw keys.

## Pages and stored keys

| Page                       | Entry                                 | Purpose                                                             |
| -------------------------- | ------------------------------------- | ------------------------------------------------------------------- |
| `index.html`               | `ts/landing/entry.ts`                 | Landing page, store panel                                           |
| `html/simulator.html`      | `ts/simulator/entry.ts`               | Training (`?mode=simple` simple road; `?seed=<n>` repeatable)       |
| `html/traffic.html`        | `ts/traffic/entry.ts`                 | Live traffic jam                                                    |
| `html/rush-hour.html`      | `ts/rush-hour/entry.ts`               | Rush Hour: a city drives out of its houses, no brains (`?seed=<n>`) |
| `html/race.html`           | `ts/race/entry.ts`                    | Racing (`?mode=camera` or `?mode=phone`)                            |
| `html/world.html`          | `ts/world/entry.ts`                   | World editor                                                        |
| `html/human-training.html` | `ts/simulator/humanTraining/entry.ts` | Human backpropagation (`?mode=simple`)                              |
| `html/gallery.html`        | `ts/gallery/entry.ts`                 | Component gallery: every UI element on its own (`?show=<id>`)       |

Every key is declared in `LS_KEYS` and listed here `[check]`; the landing page's `<store-panel>` can export or delete each.

| `localStorage` key                       | Content                                         |
| ---------------------------------------- | ----------------------------------------------- |
| `bestPool`                               | Top-K car configs with brains                   |
| `raceCars`                               | Cars loaded on the race page                    |
| `editorWorld`                            | World saved by the editor                       |
| `loadedWorlds` / `loadedCars`            | User-loaded `.world` / `.car` files             |
| `humanTrainedCar`                        | Human-backprop brain (one `CarInfo`)            |
| `store:activeWorld` / `store:activeCar`  | Active store selection                          |
| `sim:worldLayers` / `editor:worldLayers` | Layer visibility in the simulators / the editor |
| `sim:signageLanguage`                    | Signage display language                        |
| `markerThreshold`                        | Phone-camera marker detection threshold         |

## Doc map

| Area                                                                | Read                                                          |
| ------------------------------------------------------------------- | ------------------------------------------------------------- |
| Layers, enforced rules in full, UI tiers, page contract, frame loop | `docs/Architecture.md`                                        |
| Frame cost, spatial indexes, culling, time-sliced generation        | `docs/Performance.md`, `docs/Math.md`                         |
| Simulators, training session, human backprop, neural network        | `docs/Simulators.md`, `docs/NeuralNetwork.md`, `docs/Race.md` |
| Car, sensors, physics, controls, touch gestures, keyboard routing   | `docs/Physics.md`, `docs/Controls.md`, `docs/Keyboard.md`     |
| World editor, OSM import, road geometry, signage                    | `docs/WorldEditor.md`, `docs/OSMImport.md`, `docs/Units.md`   |
| Viewport, mini-map, 3D camera                                       | `docs/Viewport.md`, `docs/Camera.md`                          |
| Save format, validation, store, `localStorage`                      | `docs/SaveLoad.md`, `docs/Store.md`                           |
| CSS tokens and components                                           | `docs/DesignSystem.md`                                        |
| Tests and the gate; agent harness, task branches, Graphify          | `docs/Testing.md`, `docs/AgentWorkflow.md`                    |
