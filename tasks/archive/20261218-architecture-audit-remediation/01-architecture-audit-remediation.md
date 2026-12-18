# Architecture Audit Remediation

**Date:** 2026-11-27  
**Slug:** `architecture-audit-remediation`  
**Plan order:** 01 of 01 — execute phases in order  
**Branch:** `architecture-audit-remediation-impl` (created from clean `master` on 2026-12-18 — see "Plan amendments")  
**Recommended implementation agent:** `build` (`opencode-go/deepseek-v4.1-flash`) via the `task` tool  
**Audience:** an implementation agent with **zero prior conversation context**. This file is the complete specification; no audit transcript or prior chat is required.  
**Entry points affected:** `html/world.html`, `html/simulator.html`, `html/traffic.html`, `html/race.html`, `html/human-training.html`; shared import-path changes also affect code loaded by `index.html`. No HTML markup changes are planned.  
**Save-file impact:** none — `.car` and `.world` schemas are unchanged  
**Backward compat:** preserved — brain dimensions, public simulator/debug APIs, localStorage keys, and saved data formats remain unchanged

## Goal

Resolve all ten confirmed findings from the 2026-11-27 architecture audit: world-editor layer violations, sensor/renderer coupling, misplaced serialization helpers, inverted UI-template ownership, the acknowledged simulator-car renderer debt, five type-only import hygiene issues, stale documentation, phone-camera debug overlay constants/leftovers, Atomic Design taxonomy drift, and the two cohesive extraction opportunities in `HumanBackpropSimulator`.

This is a behavior-preserving architectural remediation, not a feature change. The only intentional visual difference is removal of the phone-camera detector's debug centroid dots; the driving/steering overlay and all control behavior remain intact.

## Baseline and verification facts

The audit observed, before this task began:

- `npx tsc --noEmit`: zero errors.
- `npm run lint:log`: zero problems.
- Prettier check: clean.
- `npm test`: **104 test files, 1539/1539 tests passed**.
- Playwright visual tests were not run during the audit and must be run for this remediation.
- The graphify graph was stale. Do not treat graph locations as evidence without reading current source.

New tests in this task will increase the test/file counts. Measure the final counts with `npm test`; do not force the final count to equal the baseline and do not update documentation with guessed numbers.

## Plan amendments (2026-12-18, pre-implementation review)

The plan was re-checked against current `master` (`3674991`) before implementation. The baseline above was reproduced exactly (typecheck, lint, and Prettier clean; 104 files / 1539 tests). Every line reference and symbol named below was confirmed in source. The following corrections apply and are already folded into the sections they affect:

1. **Branch.** The original `architecture-audit-remediation` branch only ever carried this plan file and was squash-merged into `master` as PR #52; it still exists on `origin` with a history that has diverged from `master`. Reusing the name would need a force-push, which this plan forbids. Implementation therefore happens on a new branch, `architecture-audit-remediation-impl`, cut from clean `master`.
2. **Paths.** All paths in this file are repo-relative (the original used one machine's absolute prefix).
3. **Generated output is not committed.** `js/` and `graphify-out/` are gitignored, so commits contain source, tests, the task file, and docs only. `npm run rebuild` is still required locally (the visual suite serves `js/`).
4. **World-editor test location (Phase 1D).** The coordinator test moves with its subject to `tests/unit/world/page/worldEditorPage.test.ts` (tests mirror `ts/`; same directory depth, so its relative imports and `vi.mock` paths are unchanged apart from the module under test).
5. **Render plan without `rank` (Phase 2B).** The originally specified `rank` field would be written by the adapter and never read by the renderer. Pool collections are instead kept best-first (index 0 = top rank) and the renderer walks them back-to-front, which is exactly the existing layering. Filtering current-pool members out of the previous pool preserves relative order, so no index needs to travel with the item.
6. **Lazy renderer instance (Phase 2B).** The pure renderer creates its shared `CarRenderer` on first draw rather than at module load, because `CarRenderer`'s constructor touches `Image` and the module must stay importable in Node tests.
7. **Lint guard proof (Phase 1E).** The new restricted-import block is verified by temporarily adding a forbidden import to an editor file and confirming ESLint reports it, then reverting.
8. **Testable plan builder and renderer test (Phase 2B).** The adapter exposes a pure `buildSimulatorCarDrawPlan(...)` next to the `drawSimulatorCars(ctx, ...)` wrapper so the classification can be asserted without a canvas, and the pure renderer gets its own recording-canvas test. The visual suite masks every canvas, so without these nothing would catch a layering or culling regression.
9. **Visual baseline first.** `npm run test:visual` is run on untouched `master` before any change, so that pre-existing or platform-only failures (the committed baselines were captured on macOS) are not attributed to this work and are not hidden by updating baselines.

## Context (read first)

Read these files fully or to the specified extent before editing. Also read `AGENTS.md` fully; its architecture, testing, import-path, generated-output, and documentation rules apply throughout.

### World editor and shared utilities

- `ts/world/editors/worldEditor.ts` — current 634-line Layer-4 page coordinator incorrectly located under Layer-2 `world/editors/`; upward imports are at lines 17-28, initial-world selection at 140-155, world initialization at 311-358, save behavior at 434-468, and frame behavior at 561-633.
- `ts/world/editors/worldEditorOsmImport.ts` — OSM domain collaborator; concrete `Viewport` and UI view types are at lines 2 and 16-17, options at 39-53.
- `ts/world/editors/graphEditor.ts`, `corridorEditor.ts`, `inspectEditor.ts`, `markingEditor.ts`, `segmentMetadata.ts`, and all marking subclasses — use structural domain ports instead of concrete viewport/keyboard/UI types.
- `ts/world/entry.ts` — production `WorldEditor` import at line 4, duplicate side-effect import at 46, construction/public debug handle at 78-96.
- `ts/world/types.ts` — canonical shared world/editor types; currently ends with `WorldDrawOptions`.
- `ts/input/types.ts` and `ts/input/keyboardManager.ts` — neutral input contracts and the current `ShortcutBinding` definition.
- `ts/ui/organisms/worldEditorPanel.ts` — `BrushState` and `SegmentMetadata` currently at lines 13-47.
- `ts/viewport/viewport.ts` — the real viewport already satisfies the required structural editor port (`canvas`, `zoom`, `offset`, `getMouse()`).
- `ts/store/storeManager.ts` — editor-world persistence at lines 272-294 and active-world APIs at 354-371 and 512-520.
- `ts/store/serialization.ts` — pure `safeJsonParse` and `stripFileExtension` functions with no store dependency.
- `tests/unit/world/editors/worldEditor.test.ts` and the other editor tests — preserve construction, public methods, mode lifecycle, OSM behavior, generation, and draw behavior.
- `eslint.config.mjs` — existing Layer-1 `no-restricted-imports` example at lines 123-157.

### Rendering and UI hygiene

- `ts/car/sensors/sensor.ts` and `ts/rendering/sensorRenderer.ts` — current type-level back-import and renderer delegation.
- `ts/car/rendering/carRenderer.ts` — `CarDrawData`, sensor drawing at line 94, and the plain-shape renderer pattern.
- `ts/car/car.ts` — `toDrawData()` at lines 389-405.
- `ts/simulator/training/rendering/carRenderer.ts` — acknowledged `Car[]` renderer debt and exact pool layering/culling behavior.
- `ts/simulator/training/modes/worldModeBehavior.ts` and `simpleModeBehavior.ts` — the two `drawSimulatorCars` call sites.
- `ts/ui/organisms/trafficPanel.ts`, `humanTrainingPanel.ts`, and `humanTrainingConfigModal.ts` — organisms importing templates from simulator domain folders.
- `ts/car/controls/cameraControls.ts` — `DetectionOverlay` and `#drawDetectionOverlay()` at lines 154-169.
- `ts/ui/atoms/collapsibleToolbar.ts` and `styles/molecules/_collapsible-toolbar.css` — DOM-building helper currently filed as an atom.

### Human Backpropagation

- `ts/simulator/humanTraining/humanBackpropSimulator.ts` — 753 lines; accuracy state at 61-63, autosave state at 65-66, update ordering around 396-425, accuracy calculation at 439-500, visualizer match at 584, crash handling at 638-653, and panel save/clear/restart handlers at 663-699.
- `ts/car/brain/carLearningManager.ts` — reuse its exported `ControlSnapshot` interface; do not duplicate the four-control shape.
- `ts/simulator/core/simulatorShell.ts` — update/draw throttling; autosave counts eligible simulator updates, not wall-clock time or RAF callbacks.
- `ts/ui/organisms/humanTrainingPanel.ts` — presentation boundary; no panel changes are needed.

## Scope

- **In scope:**
  1. Move generic serialization helpers to the neutral math utility layer and update every importer.
  2. Move the world-editor page coordinator to a documented Layer-4 host, introduce structural editor/persistence/view/UI ports, and add lint enforcement for domain editors.
  3. Replace the `Sensor`/`SensorRenderer` type cycle with plain sensor draw data and complete the simulator-car renderer migration through a domain-to-render-plan adapter.
  4. Move three panel templates into `ts/ui/organisms/`, fix the five reported type-only imports, clean the camera debug overlay, and relocate `makeToolbarCollapsible` to molecules.
  5. Extract `AccuracyTracker` and `BrainAutoSave` with focused DOM-free unit tests while preserving all current accuracy, reset, cadence, save, crash, and clear semantics.
  6. Run full validation, refresh graphify after code approval, synchronize all affected documentation, and follow the branch/commit/push workflow below.
- **Out of scope:**
  - Any car physics, brain topology, neural-network inference, sensor input-dimension, OSM geometry, road-generation, or save-schema behavior change.
  - New runtime dependencies, barrel files, compatibility re-exports at violating old paths, or direct edits to generated `js/` files.
  - Broad splitting of unrelated large files or a repository-wide `import type` migration beyond files touched by this plan.
  - The audit's unconfirmed hypotheses: relocating `PreviewSimulatorEngine`, changing coverage thresholds, redesigning the two rendering homes beyond the documented changes here, or adding a new `window.__sim` debug API/test contract.
  - Visual baseline updates unless a real, intentional non-canvas UI difference requires review. The existing visual tests mask canvases; do not update baselines merely to hide regressions.
  - Merging the branch, deleting it, or opening a PR unless the user explicitly asks.

## Implementation

### Phase 1 — Neutral serialization and world-editor layer boundaries (findings F1 and F3)

#### 1A. Move serialization utilities without a compatibility shim

- Move `ts/store/serialization.ts` to `ts/math/serialization.ts` with function implementations unchanged. These are pure generic utilities, so Layer-1 math is the neutral home; this removes L2/L3 → store imports.
- Move `tests/unit/store/serialization.test.ts` to `tests/unit/math/serialization.test.ts` and import from `../../../ts/math/serialization.js`.
- Update all current importers; do not leave `ts/store/serialization.ts` as a re-export:
  - `ts/store/storeManager.ts` → `../math/serialization.js`.
  - `ts/ui/molecules/poolTable.ts`, `assetSelectors.ts`, `ts/ui/organisms/trainingInitModal.ts`, `storePanel.ts`, `ts/simulator/core/simulatorShell.ts`, and `ts/simulator/humanTraining/humanBackpropSimulator.ts` → `../../math/serialization.js`.
  - `ts/simulator/training/genetics/storageManager.ts` → `../../../math/serialization.js`.
  - The new world-editor persistence adapter below imports `../../math/serialization.js`; the old world-editor import disappears with the host move.
- Run `npm run rebuild` after the move so stale `js/store/serialization.js` output is removed. Never edit `js/` manually.

#### 1B. Introduce neutral domain/input contracts

- Move `ShortcutBinding` unchanged from `ts/input/keyboardManager.ts` into `ts/input/types.ts`. Add:
  ```ts
  export interface KeyboardBindingManager {
    pushBindings(bindings: ShortcutBinding[]): void;
    popBindings(): void;
  }
  ```
- In `keyboardManager.ts`, import the shared types and re-export `ShortcutBinding` so existing consumers such as `ts/input/viewShortcuts.ts` remain compatible. `KeyboardManager` may explicitly `implements KeyboardBindingManager`; its routing behavior stays unchanged.
- Move `BrushState` and `SegmentMetadata` unchanged from `ts/ui/organisms/worldEditorPanel.ts` into `ts/world/types.ts`. In the UI panel, import and re-export both types from `../../world/types.js` to preserve UI-side consumers while making the world domain canonical.
- Add this structural viewport port to `ts/world/types.ts`; the real `Viewport` already satisfies it, so no runtime wrapper is needed:
  ```ts
  export interface EditorViewport {
    readonly canvas: HTMLCanvasElement;
    zoom: number;
    offset: Point;
    getMouse(e: PointerEvent | MouseEvent, subtractDragOffset?: boolean): Point;
  }
  ```
- Add a persistence port to `ts/world/types.ts`. Use `object` for serialized world data to match current `StoreManager` APIs without introducing a `World`/`types.ts` type cycle:
  ```ts
  export interface WorldEditorPersistence {
    getEditorWorld(): object | null;
    getActiveWorld(): object | null;
    selectEditorWorld(): void;
    setEditorWorld(world: object): boolean;
    loadLayerVisibility(): Partial<WorldLayerVisibility> | null;
    saveLayerVisibility(visibility: WorldLayerVisibility): void;
  }
  ```

#### 1C. Decouple all domain editors, not only the coordinator

- Replace concrete `Viewport` annotations/imports with `EditorViewport` in `GraphEditor`, `CorridorEditor`, `InspectEditor`, `MarkingEditor`, all marking subclass constructors, and `WorldEditorOsmImportOptions.getViewport`.
- Replace concrete `KeyboardManager` fields and `bindKeyboard()` parameter types in graph/corridor/inspect editors with `KeyboardBindingManager`. Preserve `pushBindings`/`popBindings` order and every hidden O/H/T binding. The Layer-4 host continues to use the concrete manager for `setBindings()` and `setToggleActive()`.
- Point graph-editor and `segmentMetadata.ts` metadata imports at `world/types.ts`, not the UI panel.
- In `worldEditorOsmImport.ts`, define small structural view ports and use them in `WorldEditorOsmImportOptions`:

  ```ts
  export interface OsmImportLayersView {
    setBusy(busy: boolean): void;
    setStale(stale: boolean): void;
  }

  export interface OsmImportProgressView {
    start(title?: string): void;
    update(progress: GenerationProgress): void;
    finish(): void;
  }
  ```

  Import `GenerationProgress` with `import type` from `../generation/generationProgress.js`. The existing toolbar/progress elements already conform structurally; do not add adapter objects or change their behavior.

- Retain sanctioned cross-cutting `input/pointerGestures.js` and neutral `input/types.js` imports. Remove all `viewport/`, `mini-map/`, `store/`, `ui/`, and concrete `input/keyboardManager.js` dependencies from `ts/world/editors/**`.

#### 1D. Move the page coordinator and invert persistence

- Create `ts/world/page/worldEditorPage.ts` and move the existing exported `WorldEditor` class, `Editor` interface, private `Editors` mapped type, fields, and methods there from `ts/world/editors/worldEditor.ts`. Keep the class name and all public methods/signatures visible to callers, including `initializeEditors`, `setMode`, `disableEditors`, `setViewportMode`, `save`, `dispose`, all OSM facade methods, `regenerateItems`, `draw`, `animate`, and `pause`.
- Do not leave a re-export at the old path. `ts/world/page/` is a Layer-4 page-host location and may import viewport, mini-map, store adapters, input manager, and UI element types; `ts/world/editors/` remains the domain-tool location.
- Convert host-only UI class imports to `import type`; they are used as element types, not constructed by `WorldEditor`. Use inline `type` for mixed imports such as `WorldLayerVisibility`/`DEFAULT_LAYER_VISIBILITY` and `EditorType`.
- Add an optional third constructor argument so current two-argument construction remains valid:
  ```ts
  constructor(
    canvas: HTMLCanvasElement,
    miniMapCanvas: HTMLCanvasElement,
    persistence: WorldEditorPersistence = new StoreWorldEditorPersistence(),
  )
  ```
- Create `ts/world/page/storeWorldEditorPersistence.ts` exporting `StoreWorldEditorPersistence implements WorldEditorPersistence`. It alone owns the editor's direct storage/store integration:
  - `getEditorWorld()` = safe parse of `localStorage.getItem('editorWorld')`, preserving null on missing/malformed data.
  - `getActiveWorld()` = `StoreManager.getActiveWorld()`.
  - `selectEditorWorld()` = `StoreManager.getInstance()?.setActiveWorldId('editor')`.
  - `setEditorWorld(world)` = `StoreManager.getInstance()?.setEditorWorld(world) ?? false`.
  - Layer visibility uses the existing `editor:worldLayers` key and JSON format.
- Replace the old module-level `loadLayerVisibility()`/`saveLayerVisibility()` storage helpers with the injected port. Assign `#layerVisibility` per construction as `{ ...DEFAULT_LAYER_VISIBILITY, ...(persistence.loadLayerVisibility() ?? {}) }` before toolbar listeners call `setVisibility()`.
- Preserve initial-world priority and ordering exactly: direct editor world wins; call `selectEditorWorld()` before selector configuration; otherwise use active store world. Cast the port's serialized `object` to the existing `World` input shape at the host boundary, matching current behavior.
- In `save()`, preserve zoom/offset copying, JSON generation, store failure alert, toolbar refresh, and download order. A failed localStorage save must still download the `.world` file.
- Update `ts/world/entry.ts` to import `./page/worldEditorPage.js`; remove the redundant old side-effect import or point it at the new host. Keep `html/world.html`, `StoreManager.init()`, `window.__sim`, deep-link `?import=osm`, and `?paused=1` behavior unchanged.
- Move `tests/unit/world/editors/worldEditor.test.ts` to `tests/unit/world/page/worldEditorPage.test.ts` (tests mirror `ts/`) and import the new host path. The directory depth is unchanged, so its two-argument factory, relative imports, and existing `vi.mock` paths remain usable as they are.

#### 1E. Add regression guards

- Add an ESLint `no-restricted-imports` block for `ts/world/editors/**/*.ts`, modeled on the existing math rule. Forbid `**/viewport/**`, `**/mini-map/**`, `**/store/**`, `**/ui/**`, `**/input/keyboardManager.js`, and `**/input/viewShortcuts.js`. Do not forbid neutral input types or `PointerGestures`.
- Strengthen world-editor unit tests with injected fakes for:
  - Editor-world priority over active world and `selectEditorWorld()` timing before selector configuration.
  - Active-world fallback when no editor world exists.
  - Partial stored layer visibility merging over defaults and persistence of subsequent changes.
  - Save delegation after viewport zoom/offset copying; `false` retains alert + refresh + download behavior.
  - OSM view port `start`/`update`/`finish` and busy true/false cleanup on success and failure.
- Preserve the existing per-frame graph-hash reuse, auto-regeneration, in-place `world.markings` OSM mutation, building provenance, generation guard, viewport culling, and mini-map behavior. See AGENTS.md sections on single `Graph.hash()`, generation, and viewport culling; do not “simplify” these during the move.

### Phase 2 — Plain sensor data and simulator-car renderer boundary (findings F2 and F5)

#### 2A. Replace the Sensor renderer back-import with draw data

- In `ts/rendering/sensorRenderer.ts`, remove `import type { Sensor }`. Define exported plain rendering types locally (using only math `Point` if desired):
  ```ts
  export interface SensorRayHitDrawData {
    x: number;
    y: number;
  }
  export interface SensorReadingDrawData extends SensorRayHitDrawData {
    state: number;
    type: 'border' | 'car' | 'trafficControl' | 'none';
  }
  export interface SensorDrawData {
    stateAware: boolean;
    rays: Point[][];
    readings: (SensorRayHitDrawData | null)[];
    sensorReadings: (SensorReadingDrawData | null)[];
  }
  ```
  Readonly array forms are acceptable if all existing sensor arrays remain assignable. Do not import `Sensor`, `SensorReading`, `IntersectionPoint`, or any other car-domain type into the generic renderer.
- Change `SensorRenderer.draw()` and its private helpers to accept `SensorDrawData`; retain every color, radius, alpha, threshold, line, and drawing-order decision exactly.
- Add `Sensor.toDrawData(): SensorDrawData` returning a new outer object with `stateAware`, `rays`, `readings`, and `sensorReadings`. Array/element copying is unnecessary because rendering only reads them. Keep `Sensor.draw(ctx)` as the public compatibility delegate, now calling `SensorRenderer.draw(ctx, this.toDrawData())`.
- Change `CarDrawData.sensor` from `Sensor` to `SensorDrawData`. In `Car.toDrawData()`, use `this.sensor?.toDrawData()`. In `CarRenderer.draw()`, replace `data.sensor.draw(ctx)` with `SensorRenderer.draw(ctx, data.sensor)`.
- Update `tests/unit/car/car.test.ts`: the old identity assertion `data.sensor === car.sensor` is intentionally no longer valid. Assert structural equality with `car.sensor?.toDrawData()` and that the outer draw-data object is not the live `Sensor` instance.
- Add focused coverage in `tests/unit/car/sensors/sensor.test.ts` proving `toDrawData()` exposes the exact current rays/readings/state and reflects subsequent sensor updates when called again.

#### 2B. Complete the acknowledged simulator-car renderer migration

- Remove `ts/simulator/training/rendering/carRenderer.ts`; do not retain the duplicate basename or its `Car[]` renderer API.
- Create `ts/simulator/training/rendering/simulatorCars.ts` as the pure renderer. It may import `CarRenderer` and plain `CarDrawData`, but must not import `Car`.
- Define a plain render plan with four ordered collections and the existing draw settings. Pool collections are **best-first** (index 0 = top rank); no separate rank field is carried because the renderer only needs their order:
  ```ts
  interface SimulatorCarDrawItem {
    data: CarDrawData;
    showSensor?: boolean;
  }
  interface SimulatorCarDrawPlan {
    regular: SimulatorCarDrawItem[];
    previousPool: SimulatorCarDrawItem[];
    currentPool: SimulatorCarDrawItem[];
    keys?: SimulatorCarDrawItem;
    viewportTop: number;
    viewportBottom: number;
    viewportLeft: number;
    viewportRight: number;
    drawMasks: boolean;
    poolColor: string;
    previousPoolColor: string;
  }
  ```
  Export the types needed by the adapter. Export `drawSimulatorCars(ctx, plan): void` as the pure renderer.
- Create `ts/simulator/training/simulatorCarDrawPlan.ts` as the **domain adapter**, not a renderer. Keep the existing public `drawSimulatorCars(ctx, cars, bestPool, viewportTop, viewportBottom, drawMasks, poolColor = 'gold', prevPoolCars = [], prevPoolColor = 'deepskyblue', viewportLeft = -Infinity, viewportRight = Infinity, keysShowSensor = false, sensorCar?)` signature here so callers retain their current argument list.
- The adapter must map each unique `Car` to one cached `CarDrawData` per call, then build the plan using the original identity sets and ordering. Split it into an exported pure `buildSimulatorCarDrawPlan(...)` (same arguments minus `ctx`, returns the plan — this is what the unit test exercises) and the thin `drawSimulatorCars(ctx, ...)` wrapper that builds the plan and hands it to the renderer:
  - Regular cars keep `cars` order and exclude current/previous pool members and `type === 'KEYS'`.
  - Previous-pool entries keep `prevPoolCars` order and exclude current-pool members.
  - Current-pool entries keep `bestPool` order and use `showSensor = sensorCar ? car === sensorCar : i === 0`, where `i` is the index in `bestPool`.
  - The KEYS entry is the first `type === 'KEYS'` car in `cars` (even if it is also a pool member, as today) and uses `keysShowSensor`.
  - Import the pure renderer under an alias and invoke it with the completed plan.
- In the pure renderer, use a lazily created shared `CarRenderer` to draw `item.data`; no item may expose a live `Car`. Preserve original behavior exactly:
  - Regular batch: alpha 0.2, four-sided culling, `showMask: drawMasks`, then restore alpha to 1.
  - Previous pool: back-to-front (last index first), top/bottom culling only, mask + name + previous-pool color.
  - Current pool: back-to-front (last index first), top/bottom culling only, selected sensor + mask + name + pool color.
  - KEYS: top/bottom culling only, `drawMasks`, and `keysShowSensor`.
- Update `worldModeBehavior.ts` and `simpleModeBehavior.ts` to import the adapter from `../simulatorCarDrawPlan.js`; call arguments stay unchanged. Update side-effect imports in `ts/simulator/entry.ts`, `ts/race/entry.ts`, and `ts/simulator/humanTraining/entry.ts` so no old `training/rendering/carRenderer.js` path remains.
- Add `tests/unit/simulator/training/simulatorCarDrawPlan.test.ts` using existing car test helpers/Image mocks. Verify shared identity mapping, regular/pool/KEYS classification, current-over-previous precedence, order preservation, default/selected sensor choice, and viewport/default option propagation. Also add `tests/unit/simulator/training/rendering/simulatorCars.test.ts`, which drives the pure renderer with a recording canvas mock and hand-built plain draw data (no `Car`) to pin the layer order, back-to-front pool walk, culling rules, and the alpha reset — the visual suite masks canvases, so it cannot catch a layering regression.

### Phase 3 — UI ownership and low-severity hygiene (findings F4, F6, F8, and F9)

#### 3A. Colocate organism templates with their organisms

Move these files without changing their template markup or behavior:

- `ts/simulator/traffic/templates/trafficPanelTemplate.ts` → `ts/ui/organisms/trafficPanelTemplate.ts`.
- `ts/simulator/humanTraining/templates/humanTrainingPanelTemplate.ts` → `ts/ui/organisms/humanTrainingPanelTemplate.ts`.
- `ts/simulator/humanTraining/templates/humanTrainingConfigModalTemplate.ts` → `ts/ui/organisms/humanTrainingConfigModalTemplate.ts`.

Each moved template requires one mechanical import-path correction: change its `numInputRowHtml` import from `../../../ui/molecules/numInputRow.js` to `../molecules/numInputRow.js`. Leave all other template contents unchanged.

Update `trafficPanel.ts`, `humanTrainingPanel.ts`, and `humanTrainingConfigModal.ts` to import `./<template>.js`. Update side-effect template imports in `ts/traffic/entry.ts` and `ts/simulator/humanTraining/entry.ts`. Remove the emptied template directories through the file moves/rebuild; do not leave re-export shims.

#### 3B. Fix the reported type-only imports

Use inline `type` in mixed imports and `import type` for wholly type-only imports:

- `ts/world/generation/treeGenerator.ts`: `Tree` value + `type TreePrototype`.
- `ts/world/generation/worldGenerator.ts`: `Tree`/`buildTreePrototypes` values + `type TreePrototype`; also mark `GenerationProgress` and `GenerationProgressCallback` as types in their existing mixed import.
- `ts/camera/camera.ts`: `import type { IWorld }`.
- `ts/world/simple/simpleWorld.ts`: `import type { IWorld, WorldDrawOptions }`.
- The moved world-editor page: `import type { EditorType }` and type-only UI element imports as specified in Phase 1.

#### 3C. Remove phone-camera debug centroid leftovers and name overlay colors

- In `ts/car/controls/cameraControls.ts`, add named module constants for the forward, reverse, and neutral overlay colors and use them for the wheel fill instead of inline `'blue'`, `'red'`, and `'gray'`.
- Remove `centroids` from `DetectionOverlay`, remove its construction in `#processMarkers()`, and delete the lime centroid-dot loop in `#drawDetectionOverlay()`. This is the task's only intentional visual change: debug dots disappear; the detected wheel overlay, mirrored video, marker processing, thresholds, and driving controls do not change.
- Keep the existing comment explaining that mirrored video is a pixel buffer for `getImageData()`, not a simulation-loop render violation.

#### 3D. Correct collapsible-toolbar taxonomy

- Move `ts/ui/atoms/collapsibleToolbar.ts` → `ts/ui/molecules/collapsibleToolbar.ts` unchanged. It creates/compounds DOM and therefore belongs with the six molecule toolbars that consume it.
- Update `editorToolbar.ts`, `animationLoopToolbar.ts`, `layoutToolbar.ts`, `worldSetup.ts`, `worldLayersToolbar.ts`, and `shortcutsToolbar.ts` from `../atoms/collapsibleToolbar.js` to `./collapsibleToolbar.js`.
- Update the source-path comment in `styles/molecules/_collapsible-toolbar.css`. Do not change collapse state, storage keys, DOM structure, or styling.

### Phase 4 — Extract Human Backpropagation collaborators (finding F10)

#### 4A. Extract `AccuracyTracker`

- Create `ts/simulator/humanTraining/accuracyTracker.ts` with module-level `ACCURACY_WINDOW_SIZE = 120` and these public contracts:

  ```ts
  export type MatchChannels = (boolean | null)[];
  export interface AccuracySample {
    damaged: boolean;
    human: ControlSnapshot;
    brain: ControlSnapshot;
  }
  export interface AccuracyPanelUpdate {
    match: MatchChannels;
    pct: number | null;
    perChannel: (number | null)[];
  }

  export class AccuracyTracker {
    get currentMatch(): MatchChannels;
    resetWindow(): void;
    update(sample: AccuracySample): AccuracyPanelUpdate | null;
  }
  ```

- Reuse `ControlSnapshot` from `ts/car/brain/carLearningManager.js` and `NN_OUTPUT_COUNT` from `ts/car/config.js`; channel order is forward, left, right, reverse.
- Move ownership of the rolling window and current match array out of the simulator. Preserve semantics exactly:
  - Active frame: compare brain against raw human controls, update current matches, append one sample, evict one oldest sample above 120, and calculate overall/per-channel percentages over retained samples with `Math.round`.
  - Idle frame (all four raw human controls false): set current match to four nulls and return `null`; do not append, clear history, or call panel setters.
  - Damaged frame: clear history, set current match/per-channel values to null, and return an explicit null-percentage update.
  - `resetWindow()` clears history only. It does not clear current matches, emit a panel update, or directly reset displayed percentages.
- Keep a thin `HumanBackpropSimulator.#updateAccuracy()` adapter after `Car.update()`. It reads `(this.#car.controls as Controls).humanControls` and `this.#car.lastBrainOutput`, calls the tracker, returns immediately on `null`, and otherwise calls `setAccuracy()` then `setPerChannelAccuracy()` in the existing order.
- Replace only the existing window-reset call sites (new brain, autopilot change, crash, restart drive) with `resetWindow()`. Do not add resets to saved-brain entry or generic inline config rebuilds. Pass `#accuracyTracker.currentMatch` to the network visualizer.

#### 4B. Extract `BrainAutoSave`

- Create `ts/simulator/humanTraining/brainAutoSave.ts`:

  ```ts
  export const HUMAN_TRAINED_CAR_KEY = 'humanTrainedCar';
  export interface BrainSaveStorage {
    setItem(key: string, value: string): void;
  }
  export interface BrainAutoSaveOptions {
    getCarInfo: () => CarInfo | null;
    storage: BrainSaveStorage;
    onSaved: () => void;
  }

  export class BrainAutoSave {
    constructor(options: BrainAutoSaveOptions);
    saveNow(): void;
    tick(): void;
  }
  ```

- Own the existing 60-update counter and immediate JSON save. `saveNow()` no-ops for null info; otherwise it writes `JSON.stringify(info)` under `humanTrainedCar` and then calls `onSaved()`. It does not reset the counter. `tick()` increments once, calls `saveNow()` at 60, then resets the counter to zero, preserving current statement order.
- Instantiate it in `HumanBackpropSimulator` with lazy closures: `getCarInfo: () => this.#car?.toInfo() ?? null`, `storage: localStorage`, and `onSaved: () => this.#panel.setSaveState(true)`. Never capture the initial car object.
- Replace `beforeunload`, crash, manual Save, and periodic saves with `saveNow()`/`tick()` at their existing locations. Use `HUMAN_TRAINED_CAR_KEY` for modal restore and Clear; delete the old `#saveCar()` and counter fields.
- Do not add dirty checks, timers, exception recovery, counter resets on immediate save, or a Clear disable flag. Clear still removes the key and a later scheduled autosave may recreate it. Manual Save retains its existing status text behavior.
- Leave modal orchestration, inspector throttling, `#trainingFrames`, keyboard bindings, saved/unsaved orange-dot decisions, and learning logic in their current owners.

#### 4C. Add DOM-free collaborator tests

- Add `tests/unit/simulator/humanTraining/accuracyTracker.test.ts` covering initial nulls, exact channel order/comparison, rolling 120-sample eviction, idle-frame freeze/no insertion, reset-history-only semantics, damaged reset, and `Math.round` behavior.
- Add `tests/unit/simulator/humanTraining/brainAutoSave.test.ts` with fake storage/provider/callbacks covering 59/60/61/120-tick cadence, exact key/JSON/callback order, null car, immediate save not resetting cadence, lazy replacement-car lookup, and repeated saves of unchanged info.
- These tests must not require DOM, canvas, `Image`, `Car`, or a real localStorage global.

## Brain / persistence considerations

No neural-network layer dimensions, sensor configuration, brain serialization, `.car` schema, `.world` schema, or brain-compatibility rule changes are permitted. `SensorDrawData` and render plans are ephemeral rendering objects only.

The existing `editorWorld`, `editor:worldLayers`, and `humanTrainedCar` keys and their serialized formats remain unchanged. `store:activeWorld` behavior remains unchanged. No new localStorage key is introduced. Save/load stays backward-compatible with existing worlds, cars, and brains.

## Acceptance criteria

### Architecture and behavior

- `ts/world/editors/**` contains no imports from viewport, mini-map, store, UI, or concrete keyboard-manager modules; the new ESLint guard fails if one is reintroduced.
- `WorldEditor` lives at `ts/world/page/worldEditorPage.ts`, retains its public API and two-argument construction, and has no old-path compatibility shim. World boot, save/download, mode switching, generation, OSM import/deep link, pause, and `window.__sim` behavior remain intact.
- No source or test import references `ts/store/serialization.ts`, `ts/simulator/training/rendering/carRenderer.ts`, the three old simulator template paths, or `ts/ui/atoms/collapsibleToolbar.ts`; clean rebuild leaves no corresponding stale compiled files.
- `ts/rendering/sensorRenderer.ts` and `ts/simulator/training/rendering/simulatorCars.ts` import no `Car`/`Sensor` domain classes. Sensor rays, car pool layering, masks, names, colors, alpha, culling, and sensor selection render identically.
- All three panel templates live beside their organisms, all reported type-only imports are corrected, and the collapsible helper lives in molecules with unchanged toolbar behavior.
- Phone-camera steering and wheel overlay still work; debug centroid dots and the unused `centroids` draw-data field are gone, and overlay colors are named constants.
- Accuracy uses a 120-non-idle-sample rolling window, idle frames do not rewrite panel percentages, reset behavior remains history-only, and visualizer matches follow current tracker state.
- Autosave still writes every 60 eligible updates plus the existing immediate-save events, does not reset cadence on immediate saves, and preserves Clear/reload/saved-indicator behavior.
- All new unit tests pass, including world persistence ports, sensor draw data, simulator render-plan construction, accuracy tracking, and autosave cadence.

### Required verification

The build agent runs and reports exact results for:

1. `npm run rebuild` after file moves and again at the end — zero errors and no stale generated output.
2. `npm run fix:all` — formatting and lint auto-fix completed.
3. `npx tsc --noEmit` — zero errors.
4. `npm run lint:log` — zero errors/warnings beyond the repository's accepted baseline; new restricted-import violations are not allowed.
5. `npm run format:check` — clean.
6. `npm test` — all existing and new tests pass; record the observed file/test counts for documentation.
7. `npm run test:visual` — all visual tests pass, especially world editor, simulator, traffic, race, human training, and landing. Do not update baselines to conceal failures. If the browser environment genuinely cannot run them, stop and report the limitation rather than claiming they passed.
8. Targeted manual smoke checks where browser automation does not cover behavior: world save/download and OSM deep link, training pool/sensor rendering, human-backprop save/clear/restart, and phone-camera overlay if camera hardware is available. Clearly label anything not manually exercised.

### Git completion requirements

- Each implementation phase is committed and pushed separately using the workflow below; no unrelated files are staged.
- The final branch contains only intended source, test, task, and documentation changes for this remediation (`js/` and `graphify-out/` are gitignored and never committed).
- The branch is left unmerged for the user. No force-push, history rewrite, or merge to `master`.

## Agent handoff and git workflow

### Recommended handoff

Use the **`build`** agent for Phases 1-4. The plan is deliberately explicit so the cheaper implementation model can execute it without prior context. Use **`reviewer`** for the normal code/docs review loops and **`architect`** for a final read-only verification that the original ten findings are closed. The planner owns graphify and documentation.

Suggested build handoff prompt:

```text
Read tasks/01-architecture-audit-remediation.md fully before doing anything. Implement Phases 1-4 exactly, in order, with zero reliance on prior conversation context. Do not edit documentation; the planner owns docs. Follow the per-phase commit/push checkpoints and final verification requirements. Run npm run rebuild and npm run fix:all before reporting done. Report files changed, tests run with exact results, commits/pushes created, and any skipped item or limitation.
```

### Branch, commit, and push checkpoints

Work happens on `architecture-audit-remediation-impl`, cut from clean `master` (see "Plan amendments" for why the original branch name is not reused). Do not create another task branch or reset existing history.

Before every commit, inspect `git status`, the complete `git diff`, and recent `git log --oneline -10`; stage only intended files and never commit secrets or unrelated user changes. Follow existing repository commit-message style. Do not amend a failed commit, skip hooks, force-push, or use interactive rebase.

| Checkpoint                                                                           | Commit message                                      | Push                                                                 |
| ------------------------------------------------------------------------------------ | --------------------------------------------------- | -------------------------------------------------------------------- |
| Phase 1 green                                                                        | `refactor: enforce world editor layer boundaries`   | First push: `git push -u origin architecture-audit-remediation-impl` |
| Phase 2 green                                                                        | `refactor: decouple sensor and simulator rendering` | `git push`                                                           |
| Phase 3 green                                                                        | `refactor: align UI ownership and hygiene`          | `git push`                                                           |
| Phase 4 green                                                                        | `refactor: extract human backprop collaborators`    | `git push`                                                           |
| Reviewer PASS, graphify, and docs complete                                           | `docs: sync architecture audit remediation`         | `git push`                                                           |
| User explicitly confirms completion and archive is requested by the normal lifecycle | `archive: architecture-audit-remediation`           | `git push`; leave branch unmerged                                    |

A phase may be committed only after its focused tests, typecheck, and lint are green. Run the complete verification matrix before the final implementation commit and again if later changes could invalidate it. If the user or reviewer changes scope, record that in the plan before continuing rather than silently deviating.

After code review passes, the planner runs `graphify update .`, performs Docs sync, requests docs review, and only archives after explicit user confirmation. Do not merge/delete the task branch or open a PR unless the user separately requests it.

## Docs to update

Documentation is planner-owned after the code reviewer returns PASS; the build agent must not edit these files.

- `AGENTS.md`
  - Document `ts/world/page/` as the Layer-4 world-editor host and the structural editor/persistence ports; retain the domain rules for `ts/world/editors/`.
  - Update the `utils.ts` split entry from `store/serialization.ts` to `math/serialization.ts`.
  - Update the TS component tree: remove the stale `latchedToggle.ts` atom example, list current atoms accurately, and place `collapsibleToolbar.ts` under molecules.
  - Update the CSS hierarchy with all existing files omitted from the stale tree: `_icon.css`, `_tooltip.css`, `_collapsible-toolbar.css`, `_generation-progress.css`, `_preview-simulator.css`, and `_world-editor-panel.css`.
  - Update Human Backpropagation notes to name `AccuracyTracker` and `BrainAutoSave`, preserving the 120-non-idle-sample and 60-eligible-update semantics.
  - Replace the stale **98 files / 1402 tests** claim with final observed counts. Leave coverage percentages unchanged unless coverage is actually rerun and measured.
- `docs/Architecture.md`
  - Fix the human-training entry to `ts/simulator/humanTraining/entry.ts`.
  - Update the DAG and World Editor table for `world/page/` versus `world/editors/`, neutral ports, and the persistence adapter.
  - Replace `store/serialization.ts` with `math/serialization.ts`.
  - Document `SensorDrawData`, the new simulator render-plan adapter/pure renderer, and the new renderer filename; remove stale `editors/worldEditor.ts`, old renderer, and simulator template-directory references.
- `docs/WorldEditor.md` — explain the page-host/domain-editor split and injected persistence/view ports without changing documented user behavior.
- `docs/Keyboard.md` — replace the stale `ts/world/editors/worldEditor.ts` coordinator reference with `ts/world/page/worldEditorPage.ts`, preserving the documented keyboard-routing behavior.
- `docs/Physics.md` — update Sensor Rendering to `Sensor.toDrawData()` + `SensorRenderer.draw(ctx, SensorDrawData)` and the CarRenderer sensor bridge.
- `docs/Simulators.md` — update the `drawSimulatorCars` section to distinguish the unchanged public domain adapter signature from the pure render-plan renderer; update Human Backpropagation accuracy/autosave ownership.
- `docs/NeuralNetwork.md` — synchronize any Human Backpropagation accuracy/autosave descriptions affected by the collaborator extraction.
- `docs/DesignSystem.md` — synchronize atom/molecule/organism inventories and the collapsible-helper path; include currently omitted existing CSS modules where the corresponding inventory is maintained.
- No new `docs/*.md` file is warranted: this is internal remediation of existing architecture, not a new user-facing subsystem.

## Implementation record (2026-12-18)

All four phases and the docs sync were committed on `architecture-audit-remediation-impl`, merged into `master` as PR #53 (squash commit `35fbff3`, all CI checks green), and the plan was then archived on the user's confirmation.

| Check                                     | Result                                                                                                                                              |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run rebuild`                         | exit 0, no stale compiled files                                                                                                                     |
| `npx tsc --noEmit` / ESLint / Prettier    | clean                                                                                                                                               |
| `npm test`                                | 109 files / 1626 tests passed (master baseline: 104 / 1539)                                                                                         |
| Playwright suite (36 tests)               | 35 passed, 1 failed — `mobile.spec.ts` "landing page renders the mobile layout" fails identically on untouched `master` (platform font/height diff) |
| Layer guard                               | temporary forbidden imports in `ts/world/editors/stopEditor.ts` produced 5 `no-restricted-imports` errors; file restored                            |
| Differential replays (temporary, deleted) | old vs new `drawSimulatorCars` over 600 random scenarios; old inline accuracy/autosave vs `AccuracyTracker`/`BrainAutoSave` over 200k random frames |
| Real-browser smoke (ad hoc)               | human-backprop accuracy/autosave/Clear/Save/Restart/reload, world save + download + reload + OSM import + `?import=osm`, training simple + world    |

Not done / not exercised:

- Visual baselines were not updated. The suite was run with the locally installed Chromium build through a local-only config, because the Playwright-pinned browser build is not installed on this machine.
- `graphify update .` was skipped — the `graphify` CLI is not installed on this machine (`graphify-out/` is gitignored).
- The phone-camera steering overlay (`cameraControls.ts`, removed dead centroid field + named overlay colours) was not exercised manually: no camera hardware. Covered by typecheck and existing tests only.
