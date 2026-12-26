# Project Architecture

## Overview

The Self-Driving Car project is a browser-based autonomous vehicle simulation platform. It demonstrates neuroevolution — evolving neural networks through genetic algorithms to produce cars that learn to navigate procedurally-generated environments.

**Key architectural principles:**

- Zero runtime dependencies — everything implemented from scratch
- No bundler — native ES modules via `<script type="module">`
- ES module imports/exports — all files use `module: "nodenext"` with `.js` import extensions
- Canvas 2D rendering with custom 3D projection for camera views

For the practical Overpass Turbo workflow, see [OpenStreetMap Import](OSMImport.md).

---

## Build Pipeline

```
┌──────────────┐     ┌─────────┐     ┌──────────────┐     ┌─────────────────┐
│  ts/*.ts     │────▶│  tsc    │────▶│  js/*.js     │────▶│ Browser         │
│  (source)    │     │ compiler│     │  (output)    │     │ <script type=   │
│  import/export│    │         │     │  import/export│    │  "module">      │
└──────────────┘     └─────────┘     └──────────────┘     └─────────────────┘
```

- `tsc --watch` recompiles on save
- `serve -p 9090` serves the root directory as static files
- Each HTML page loads exactly one `<script type="module" src="/js/path/to/entry.js">`
- The browser resolves the import graph at runtime — no manual dependency ordering needed
- `npm test` runs all unit tests via vitest (single run; 81 files, 1113 tests)
- `npm run test:fast` / `npm run test:changed` runs tests for changed files only
- `npm run test:watch` runs tests in watch mode (TDD)
- `npm run test:coverage` runs tests with coverage report in `coverage/`
- `npm run test:visual` runs Playwright visual regression tests (5 spec files, Chromium)

### Test Pipeline

**Three test directories** serve different testing needs:

| Directory        | Purpose                                                            | Framework  |
| ---------------- | ------------------------------------------------------------------ | ---------- |
| `tests/unit/`    | Pure-logic and integration unit tests (81 files, 1113 tests)       | vitest     |
| `tests/visual/`  | Playwright visual regression tests (5 spec files, Chromium)        | Playwright |
| `tests/helpers/` | Shared test utilities (`makeKnownNetwork`, `setupImageMock`, etc.) | —          |

**Unit tests** (vitest):

```
┌──────────────┐     ┌─────────┐     ┌────────────────────┐
│  ts/*.ts     │     │ vitest  │     │ Test results       │
│  tests/**/*  │────▶│ (vitest)│────▶│ (stdout + coverage)│
│  .test.ts    │     │ runner  │     │ coverage/          │
└──────────────┘     └─────────┘     └────────────────────┘
```

- Tests are authored in TypeScript (`tests/**/*.test.ts`) and executed directly by vitest (no pre-compilation needed).
- `vitest.config.ts` includes all `tests/**/*.test.ts` files (excluding `tests/visual/`).
- Test files mirror the `ts/` directory structure under `tests/unit/`.
- `tests/helpers/` contains shared test utilities (e.g. `makeKnownNetwork` for constructing deterministic neural networks; `setupImageMock` for enabling Car construction in Node; `makeCar`, `makeWorld`, `makeGraph`, `makePoint`, `makeSegment`, `mockCanvas2D`, etc.).
- Vitest `^4.1.10` is a dev dependency in `package.json`.
- Coverage thresholds are enforced in `vitest.config.ts`: statements ≥58%, branches ≥55%, functions ≥68%, lines ≥58%.
- The vitest config uses `forks` pool with `singleFork: false` for parallel test execution and `isolate: false` for ~10% overhead reduction.
- Test files are excluded from the main `tsconfig.json` compilation (`"exclude": ["tests/**/*.ts"]`).
- ESLint config (`eslint.config.mjs`) has a separate rule block for `tests/**/*.ts` with `globals: { ...globals.node }` (Node globals like `describe`, `it`, `expect`).

**Visual regression tests** (Playwright):

```
┌──────────────┐     ┌──────────────┐     ┌────────────────────┐
│  serve:9090  │     │  Playwright  │     │ Screenshots +      │
│  (webServer) │────▶│  Chromium    │────▶│ report:            │
│              │     │  headless    │     │ playwright-report/ │
└──────────────┘     └──────────────┘     │ test-results/      │
                                          └────────────────────┘
```

- 5 spec files cover the main entry points: `human-training`, `race`, `simulator`, `traffic`, `world`.
- Playwright auto-starts the static server (`npx serve -p 9090`) via `webServer` config.
- Baselines stored in `tests/visual/baselines/` — committed to the repo.
- **Single worker** and **`forbidOnly`** in CI; retries 2× on failure in CI mode.
- `npm run test:visual:update` regenerates baselines (set `PLAYWRIGHT_UPDATE_SNAPSHOTS=1`).
- Allowed to fail in CI (`continue-on-error: true`); failure screenshots uploaded as artifacts.

### Import Path Convention

TypeScript `module: "nodenext"` requires `.js` extensions in import paths, even though the source file is `.ts`:

```typescript
// In ts/world/world.ts:
import { Point } from '../math/primitives/point.js'; // resolves to point.ts
import { Segment } from '../math/primitives/segment.js'; // resolves to segment.ts
import { Graph } from '../math/graph/graph.js';
import { Envelope } from '../math/primitives/envelope.js';
```

### Entry Points

| Page                       | Entry module                          |
| -------------------------- | ------------------------------------- |
| `html/simulator.html`      | `ts/simulator/entry.ts`               |
| `html/traffic.html`        | `ts/traffic/entry.ts`                 |
| `html/rush-hour.html`      | `ts/rush-hour/entry.ts`               |
| `html/race.html`           | `ts/race/entry.ts`                    |
| `html/world.html`          | `ts/world/entry.ts`                   |
| `html/human-training.html` | `ts/simulator/humanTraining/entry.ts` |
| `html/gallery.html`        | `ts/gallery/entry.ts`                 |
| `index.html`               | `ts/landing/entry.ts`                 |

### Dependency Graph (Import Order)

The module dependency graph is a DAG. Each file `import`s only from lower layers:

```
math/primitives (Point, Segment, Polygon, Envelope)
  → math/utils (lerp, distance, etc.)
  → math/graph (Graph)
  → math/spatialGrid, math/osm-importer
  → rendering (drawPoint, drawSegment, drawPolygon, drawEnvelope)
  → storage/localStore (the only localStorage access point; key registry)
  → world: items, markings, editors (Layer 2 tools — ports only, see below), corridor, traffic (road network, lights)
  → world/world, world/simple/simpleWorld, world/loader
  → camera, viewport, mini-map
  → audio
  → car: config, carState, sensorRaycaster, sensors, controls, physics
  → car/brain (CarBrainAdapter — sole bridge to NeuralNetwork)
  → car/car, car/loader
  → neural-network
  → store
  → simulation: types, spatialGridUtils, trafficControlUtils, genetics (DOM-free services)
  → ui: molecules + organisms (world-setup, layout-toolbar, training-panel, etc.)
  → simulator: training modes, layout manager
  → simulator/core (SimulatorShell)
  → simulator/training/trainingSimulator
  → simulator/traffic/trafficSimulator
  → simulator/rushHour/rushHourSimulator
  → simulator/racing/raceSimulator
  → simulator/humanTraining/humanBackpropSimulator (+ AccuracyTracker, BrainAutoSave, TeachingProgress, CrashRewind)
  → world/page (WorldEditor page host + StoreWorldEditorPersistence)
  → entry points (import everything needed and bootstrap)
```

**Critical Rules:**

1. **No circular imports** — The graph must remain acyclic. If a cycle appears, extract shared types into a new file.
2. **Import from `.js` files** — TypeScript for `nodenext` needs the `.js` extension in import paths.
3. **Single entry per page** — All dependencies are reachable via the import graph from one entry point.
4. **`StoreManager.initWithActiveWorld()`** is called at the top of each app entry module — it fetches the manifest, the bundled cars and the body of the selected world before the app boots. Other bundled worlds are listed from the manifest and fetched when picked (see [Store.md](Store.md)).

---

## Module Dependency Graph

```mermaid
graph TD
    Math[Math Primitives] --> Graph
    Math --> Polygon
    Math --> Envelope
    Graph --> World
    Polygon --> World
    Envelope --> World
    World -->|IWorld| TrainingSimulator
    SimpleWorld -->|IWorld| TrainingSimulator
    World -->|IWorld| RaceSimulator
    WorldLoader --> TrainingSimulator
    WorldLoader --> RaceSimulator
    WorldLoader --> WorldEditor
    CarState --> CarPhysics
    CarState --> Car
    Controls --> Car
    CarBrainAdapter --> Car
    Car --> TrainingSimulator
    Car --> RaceSimulator
    Car --> TrafficSimulator
    TrainingPanel --> TrainingSimulator
    SimulatorShell --> TrainingSimulator
    SimpleTrainingStrategy --> TrainingSimulator
    WorldTrainingStrategy --> TrainingSimulator
    SimulatorShell --> TrafficSimulator
    SimulatorShell --> RaceSimulator
    TrafficPanel --> TrafficSimulator
    World -->|IWorld| TrafficSimulator
    WorldLoader --> TrafficSimulator
    Viewport --> TrainingSimulator
    Viewport --> RaceSimulator
    MiniMap --> TrainingSimulator
    MiniMap --> RaceSimulator
    Camera --> TrainingSimulator
    Camera --> RaceSimulator
    TrafficLights --> World
```

---

## Core Modules

### 1. Mathematical Foundations (`ts/math/`)

The geometric engine powering all spatial operations.

| Module                   | Responsibility                                                                                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `primitives/point.ts`    | 2D/3D position, equality checks                                                                                                                                     |
| `primitives/segment.ts`  | Line segments, projection, distance, direction vectors                                                                                                              |
| `primitives/polygon.ts`  | Closed shapes, union, intersection, containment (ray casting)                                                                                                       |
| `primitives/envelope.ts` | Rounded rectangles around segments (road surfaces)                                                                                                                  |
| `graph/graph.ts`         | Point/segment network, Dijkstra shortest path                                                                                                                       |
| `osm-importer/osm.ts`    | OpenStreetMap JSON → Point/Segment conversion + node-marking placement (lights, crossings, stops, give-ways)                                                        |
| `cellIndex.ts`           | The one uniform-grid core (`CellIndex`): cells → ids, each id returned once per query; under `SpatialHashGrid`, `TrafficControlGrid`, `OwnerGrid` and `StaticIndex` |
| `staticIndex.ts`         | `StaticIndex<T>`: exact box-overlap queries over a fixed list, in list order; `World` keeps one per kind of static geometry (`queryVisible` / `queryNear`)          |
| `spatialGrid.ts`         | Uniform spatial hash grid for fast range queries over segments                                                                                                      |
| `trafficControlGrid.ts`  | Spatial hash grid (150px cells) indexing `Light` polygons for AI traffic-light perception; rebuilt on markings change, state read live via `getState` closure       |
| `heatmapGrid.ts`         | Lazy grid-based congestion counter for the spatial heatmap overlay                                                                                                  |
| `utils.ts`               | Vector math, lerp, intersections, rotation, distance                                                                                                                |

### 2. Car System (`ts/car/`)

Vehicle physics, perception, and control abstraction. The main `Car` class is an
orchestrator — motion, collision, rendering, and AI control mapping are delegated
to focused collaborators.

| Module                       | Responsibility                                                                                                                                                                                                                    |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `config.ts`                  | Default car configuration (`maxSpeed`, `acceleration`, etc.); `PhysicsModel` type (`'arcade' \| 'realistic'`) and its tuning constants (`REALISTIC_STEER_RATE`, `REALISTIC_BRAKE_FORCE_RATIO`, `REALISTIC_ENGINE_TAPER_EXPONENT`) |
| `car.ts`                     | Orchestrator: sensor, brain, physics, renderer, controls, audio callbacks                                                                                                                                                         |
| `physics/carPhysics.ts`      | Motion (speed + translation), polygon creation, damage assessment. Steering (angle) handled by Car directly                                                                                                                       |
| `physics/sensorRaycaster.ts` | Pure ray generation and intersection logic                                                                                                                                                                                        |
| `rendering/carRenderer.ts`   | Sprite caching, mask compositing, draw (color/name/sensor from plain `SensorDrawData`)                                                                                                                                            |
| `carState.ts`                | `CarState` + `ControlsState` interfaces (breaks circular deps)                                                                                                                                                                    |
| `brain/carBrainAdapter.ts`   | Sole bridge to NeuralNetwork: create, serialize, deserialize, feedforward; `inputLayerSize(rayCount, stateAware)` picks `rayCount*2+1` (state-aware) vs `rayCount+1` (legacy)                                                     |
| `sensors/sensor.ts`          | Ray-casting state, obstacle detection, unified `sensorReadings` array; optional `trafficControls` param + `stateAware` flag for traffic-light perception                                                                          |
| `controls/controls.ts`       | Keyboard input, AI/DUMMY modes                                                                                                                                                                                                    |
| `controls/phoneControls.ts`  | Device orientation (accelerometer tilt)                                                                                                                                                                                           |
| `controls/cameraControls.ts` | Webcam-based marker steering                                                                                                                                                                                                      |
| `controls/markerDetector.ts` | K-means blue pixel clustering for markers                                                                                                                                                                                         |

**Factory method**: `Car.fromInfo(opts, info?)` provides an explicit, deterministic
path for car rehydration from persisted `CarInfo`. The existing `load(info)`
mutation-based path is kept for backward compatibility.

### 3. Neural Network (`ts/neural-network/`)

The AI brain and its visualization.

| Module          | Responsibility                                        |
| --------------- | ----------------------------------------------------- |
| `network.ts`    | Feedforward network, Level class, mutation, crossover |
| `visualizer.ts` | Real-time rendering of activations, weights, biases   |

### 4. World Editor (`ts/world/`)

Environment generation and interactive editing.

| Module                                | Responsibility                                                                                                                                       |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `world.ts`                            | World class structure, properties, draw, static loader                                                                                               |
| `generation/worldGenerator.ts`        | Procedural road/lane/separator/building/tree generation                                                                                              |
| `osmImport.ts`                        | `applyOsmGen`: puts parsed OpenStreetMap data into a world; shared by the editor and `scripts/import-city.mjs`                                       |
| `corridor.ts`                         | Standalone drivable-path object (authored or on-the-fly)                                                                                             |
| `traffic/`                            | The road network compiled from the graph, and the traffic lights every page uses                                                                     |
| `types.ts`                            | World-layer types and ports: `IWorld`, `EditorType`, `BrushState`/`SegmentMetadata`, `EditorViewport`, `WorldEditorPersistence`                      |
| `page/worldEditorPage.ts`             | `WorldEditor` — Layer-4 page host: owns `Viewport`, `MiniMap`, `KeyboardManager`, toolbars/panel wiring, save/load, and coordinates the editor tools |
| `page/storeWorldEditorPersistence.ts` | `StoreWorldEditorPersistence` — `WorldEditorPersistence` port implemented over `StoreManager` + `localStorage` (`editorWorld`, `editor:worldLayers`) |
| `editors/worldEditorOsmImport.ts`     | `WorldEditorOsmImporter` — OSM panel + chunked import; talks to the UI only through `OsmImportLayersView`/`OsmImportProgressView`                    |
| `editors/segmentMetadata.ts`          | Pure brush/segment metadata helpers shared by the graph and inspect editors                                                                          |
| `editors/graphEditor.ts`              | Road network point/segment manipulation (one-way + hard-sep)                                                                                         |
| `editors/corridorEditor.ts`           | Authors corridor world objects (start→end, tunnel mode)                                                                                              |
| `editors/markingEditor.ts`            | Base class for all marking placement tools                                                                                                           |
| `editors/*Editor.ts`                  | Specialized editors (light, stop, start, target, etc.)                                                                                               |
| `items/building.ts`                   | 3D building rendering with perspective                                                                                                               |
| `items/tree.ts`                       | Procedural multi-level tree with noisy canopy                                                                                                        |
| `markings/*.ts`                       | Traffic marking types (start, stop, light, crossing, etc.)                                                                                           |

### 5. Simulators & Training (`ts/simulator/training/`, `ts/world/simple/`)

Training environments and genetic algorithm orchestration.

| Module                                      | Responsibility                                                                                                                                                                                                               |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ts/simulation/genetics/trainingSession.ts` | `TrainingSession` — DOM-free owner of the population, best pool, generation counter and the genetic step (`nextGeneration`, `newTraining`, `save`); takes its settings as plain objects                                      |
| `ts/ui/organisms/trainingPanel.ts`          | `<training-panel>` — the session's view: shows the stats and pool it is given, holds the parameter inputs, reports clicks through `setXListener`                                                                             |
| `trainingSimulator.ts`                      | Strategy host: creates the `TrainingSession`, wires the panel to it, pushes stats and pool rows into the panel, delegates per-mode behavior to a strategy object                                                             |
| `ts/simulation/genetics/poolManager.ts`     | Pure functions for car creation, brain application, pool sorting                                                                                                                                                             |
| `ts/simulation/genetics/storageManager.ts`  | localStorage persistence: load/save/discard/legacy migration                                                                                                                                                                 |
| `modes/trafficFactory.ts`                   | Traffic row generation for simple mode                                                                                                                                                                                       |
| `modes/simpleModeBehavior.ts`               | `SimpleSimState` + pure update functions + `SimpleTrainingStrategy` class                                                                                                                                                    |
| `modes/worldModeBehavior.ts`                | Pure `updateWorldCars()` function + `WorldTrainingStrategy` class                                                                                                                                                            |
| `modes/borderCollision.ts`                  | Collision response: push cars back onto road instead of stopping                                                                                                                                                             |
| `rendering/simulatorCars.ts`                | Pure renderer: walks a `SimulatorCarDrawPlan` (layer order, viewport cull, alpha, pool colours, name labels) and calls `CarRenderer.draw` — no `Car` or pool knowledge                                                       |
| `simulatorCarDrawPlan.ts`                   | `buildSimulatorCarDrawPlan()` — classifies cars into regular / previous-pool / current-pool / KEYS layers as plain `CarDrawData` and picks the sensor car; plus the `drawSimulatorCars()` wrapper used by the mode behaviors |
| `ts/ui/organisms/*Template.ts`              | HTML template strings live beside their custom element (no `templates/` folders in domain directories)                                                                                                                       |

### 5b. Shared Simulation Services (`ts/simulation/`)

DOM-free functions shared by all canvas-based simulators (TrainingSimulator, TrafficSimulator, RaceSimulator) and by the landing preview. They are layer 4 (services), below the UI, so a panel may import them; `ts/simulator/` keeps only page code (layer 6). The genetics modules live in `ts/simulation/genetics/`, the traffic flow without neural networks in `ts/simulation/flow/` (notes: `docs/Simulators.md`, "Traffic flow").

| Module                                    | Responsibility                                                                                                          |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------- |
| `types.ts`                                | Shared domain types: `BorderMode` ('none'                                                                               | 'damage' | 'collision'), `LayoutMode` ('topview-big' \| 'camera-big') — extracted from UI molecules to prevent upward FSD imports |
| `spatialGridUtils.ts`                     | `buildRoadBorders()`, `queryBordersNearCar()`, `pointToSegmentDistanceSq()`                                             |
| `trafficControlUtils.ts`                  | `buildTrafficControls(world)` + `queryTrafficControlsNearCar(grid, car)` for AI traffic-light perception                |
| `flow/roadNetwork.ts`                     | `compileRoadNetwork(graph)`: the drawn graph as directed links between junctions, with lanes, speed and allowed turns   |
| `flow/routing.ts`                         | `findCityExits(network)` and one reverse Dijkstra tree per exit (`buildRouteTrees`)                                     |
| `flow/demand.ts`                          | `createDemand(...)`: buildings → trips (start, exit, departure time), from a `RandomSource`                             |
| `flow/carFollowing.ts`                    | The pedals: Intelligent Driver Model as pure functions                                                                  |
| `flow/flowEngine.ts`                      | `FlowEngine`: moves all cars in fixed steps of model time; state in typed arrays                                        |
| `flow/lanePlan.ts`                        | `compileLanes(network)`: which lane leads where; `planRouteLanes(...)`: the good lanes of one route                     |
| `flow/laneChange.ts`                      | `LaneChanges`: who changes lanes, for a turn, a lane that ends, or to overtake                                          |
| `flow/trafficControl.ts`                  | `compileTrafficControl(network, signs)`: lights and signs of a world as the rules the engine obeys                      |
| `flow/junctions.ts`                       | `compileJunctions(...)`: every way through a junction, whom it crosses and who goes first                               |
| `flow/signalPlan.ts`                      | `compileSignals(...)`: which light stops which road, in which phase; `Signals`: the running lights                      |
| `flow/junctionControl.ts`                 | `JunctionControl`: gives cars the right to cross, one step at a time                                                    |
| `flow/rushHourRun.ts`                     | `RushHourRun`: network, routes, demand and engine of one world as one run that can be restarted; its counters           |
| `flow/carPlacement.ts`                    | `CarPlacement.carsIn(engine, rect)`: where the visible cars are in the world, smooth between two steps                  |
| `flow/speedBands.ts`                      | The four colours of a car, by its share of the speed of its road                                                        |
| `flow/flowMetrics.ts`                     | `FlowMetrics.sample(engine)`: time lost per road, the longest queue before its end, and the cars on the road per minute |
| `flow/worstPlaces.ts`                     | `findWorstPlaces(...)`: the junctions that cost the most time, with street names and a cause                            |
| `flow/runComparison.ts`                   | `compareRuns(kept, current)`: two runs up to the same minute, in numbers and per road                                   |
| `flow/roadPicker.ts`                      | `RoadPicker.roadAt(point, reach)`: the road under a press on the map                                                    |
| `flow/roadNames.ts`                       | `roadNameOf(link)`: the street name in the signage language, else the road number                                       |
| `ts/simulator/rendering/layoutManager.ts` | Where the canvases go: `computeSimulatorLayout` (pure) and the function that applies it (page code)                     |

### 5d. Reusable Simulator Core (`ts/simulator/core/`, `ts/simulator/traffic/`, `ts/simulator/racing/`)

Scaffolding shared by every canvas-based simulator, plus the concrete simulators
built on it (Live Traffic Jam, Racing).

| Module                                    | Responsibility                                                                                                                                                                                       |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `views/simulatorPageHost.ts`              | Lightweight host object carrying toolbar/panel refs, injected into `SimulatorShell` to decouple it from page-specific DOM queries                                                                    |
| `core/simulatorShell.ts`                  | Abstract base class: canvases/contexts, viewport/camera/mini-map, panel refs (via `SimulatorPageHost`), responsive layout, network visualizer, and the render-throttled `requestAnimationFrame` loop |
| `traffic/trafficSimulator.ts`             | Live Traffic Jam: loads a world, spawns self-driving cars on click, car-vs-car collision with “ghosting” of wrecks                                                                                   |
| `traffic/trafficPanel.ts`                 | Custom element `<traffic-panel>`: per-car list (swatch, status, speed, distance, read-only config) + select/remove/clear/pause controls                                                              |
| `ts/ui/organisms/trafficPanelTemplate.ts` | HTML template string for the traffic panel (lives beside `trafficPanel.ts`)                                                                                                                          |
| `rushHour/rushHourSimulator.ts`           | Rush Hour: gives `RushHourRun` time, draws its cars and connects `<rush-hour-panel>`                                                                                                                 |
| `rushHour/flowCarsRenderer.ts`            | `drawFlowCars(ctx, cars, zoom)`: the car sprite close by, plain rectangles with one fill per colour from far away                                                                                    |
| `rushHour/jamRenderer.ts`                 | What is drawn over the roads: average speed, change against a kept run, closed roads, and the pins of places and exits                                                                               |
| `rushHour/cityPicture.ts`                 | `CityPicture`: the world without its traffic, from bitmaps when far away                                                                                                                             |
| `racing/raceSimulator.ts`                 | Racing mode: competitive race from Start to Target markings with AI opponents, corridor progress tracking, countdown                                                                                 |
| `racing/racePanel.ts`                     | Race-specific DOM construction, statistics panel, restart button, countdown UI                                                                                                                       |

`TrainingSimulator` (`ts/simulator/training/trainingSimulator.ts`) extends
`SimulatorShell` and uses the **strategy pattern** — it detects the mode from the
URL parameter (`?mode=simple`) and delegates per-frame `update()` / `draw()` calls
to either a `SimpleTrainingStrategy` or `WorldTrainingStrategy` instance
(in `modes/simpleModeBehavior.ts` / `modes/worldModeBehavior.ts`). Mode-specific
state (`SimpleSimState`, `SpatialHashGrid`) lives in the strategies while shared
helpers (`getStartInfo`, `updateRoadBorders`, `openInitModal`, …) stay on
`TrainingSimulator`.

`TrafficSimulator` and `RaceSimulator` extend `SimulatorShell` directly.

### 5e. Reusable Loaders (`ts/world/loader/`, `ts/car/loader/`)

| Module                        | Responsibility                                               |
| ----------------------------- | ------------------------------------------------------------ |
| `world/loader/worldLoader.ts` | Reusable file-input handler for loading `.world` files       |
| `car/loader/carLoader.ts`     | Reusable file-input handler for loading `.car`/`.json` files |

### 6. Math Rendering (`ts/rendering/`)

Pure renderer functions extracted from math primitives to break the cross-cutting
dependency on Canvas 2D APIs. Each function accepts a primitive as data and an
options interface for style control.

| Module                | Responsibility                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `pointRenderer.ts`    | Draws `Point` as filled/outlined circles                                                                                  |
| `segmentRenderer.ts`  | Draws `Segment` as styled lines with optional dash/cap                                                                    |
| `polygonRenderer.ts`  | Draws `Polygon` as filled and stroked closed shapes                                                                       |
| `envelopeRenderer.ts` | Draws `Envelope` by delegating to `drawPolygon`                                                                           |
| `heatmapRenderer.ts`  | Paints a `HeatmapGrid` as a viewport-culled colour overlay (blue→cyan→yellow→red)                                         |
| `sensorRenderer.ts`   | Draws sensor rays and hit-point dots from plain `SensorDrawData` (built by `Sensor.toDrawData()`); never imports `Sensor` |
| `frameLoop.ts`        | `FrameLoop` + `LoopState`: the only module that schedules animation frames; idempotent start, suspend/resume, error stop  |

These are importable by any file that needs them (World, editors, markings) via
`import { drawPoint } from '../rendering/pointRenderer.js'`.

### 7. Viewport & Rendering (`ts/viewport/`, `ts/mini-map/`, `ts/camera/`)

| Module                 | Responsibility                                                   |
| ---------------------- | ---------------------------------------------------------------- |
| `viewport/viewport.ts` | Zoom, pan, coordinate transformation (2D top-down)               |
| `mini-map/miniMap.ts`  | Scaled overview of world graph and car positions                 |
| `camera/types.ts`      | Camera interfaces (`ICameraPoint`, `ICameraRenderOptions`, etc.) |
| `camera/extrusion.ts`  | 3D extrusion helpers (buildings, cars, trees)                    |
| `camera/camera.ts`     | Frustum-based perspective projection & 3D rendering              |

### 8. Racing, Audio & Utilities (`ts/simulator/racing/`, `ts/audio/`, `ts/`)

| Module                              | Responsibility                                                                                                          |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `simulator/racing/raceSimulator.ts` | `RaceSimulator` — extends `SimulatorShell`; racing logic, car generation, countdown, corridor progress                  |
| `simulator/racing/racePanel.ts`     | `RacePanel` — DOM assembly, stats updates, toolbar wiring for the race page                                             |
| `audio/sound.ts`                    | Audio synthesis (beep, explosion, ta-daa fanfare)                                                                       |
| `math/collision.ts`                 | `polysIntersect` — edge intersection detection (moved from utils.ts)                                                    |
| `math/color.ts`                     | `getRGBA`, `getRandomColor` (moved from utils.ts)                                                                       |
| `math/serialization.ts`             | `safeJsonParse`, `stripFileExtension` — pure helpers in the math layer so no layer needs an upward import into `store/` |
| `types.ts`                          | Global type/interface declarations                                                                                      |

### 9. UI Components (`ts/ui/` — Atomic Design)

All UI components follow **Atomic Design** (Brad Frost methodology), organized
into three layers under `ts/ui/`:

| Layer         | Directory          | Description                                                                     |
| ------------- | ------------------ | ------------------------------------------------------------------------------- |
| **Atoms**     | `ts/ui/atoms/`     | Singleton utilities, base classes — no UI of their own                          |
| **Molecules** | `ts/ui/molecules/` | Single-purpose compound UI components (custom elements with templates)          |
| **Organisms** | `ts/ui/organisms/` | Complex feature panels (custom elements with state, side-effects, and children) |

**Atom-level files:**

| Module            | Responsibility                                                                                      |
| ----------------- | --------------------------------------------------------------------------------------------------- |
| `appIcon.ts`      | `<app-icon>` custom element — inlines registry SVG, `currentColor` + `.ic-*` animations             |
| `iconRegistry.ts` | Central SVG icon registry (`ICON_REGISTRY`, `IconName`) — single source of truth for every icon     |
| `tooltip.ts`      | Global tooltip behaviour (hover/focus + capture-phase Escape dismissal) for `data-tooltip` elements |
| `html.ts`         | Escaping `html` tagged template, `setHtml`, `trustedHtml` — the only way data reaches `innerHTML`   |
| `slots.ts`        | `takeChildren`, `fillSlots` — put an element's page-HTML children into its own markup               |
| `dom.ts`          | Checked page lookups: `requireElement(tag, Class)`, `optionalElement`, `requireById(id, Class)`     |
| `breakpoint.ts`   | `PHONE_MAX_WIDTH` (899), `isPhoneLayout()`, `onPhoneLayoutChange(cb)` — the one phone breakpoint    |
| `clockText.ts`    | `clockText(seconds)`: seconds since midnight as "08:05:09"                                          |
| `bootPage.ts`     | `bootPage(start)` — runs a page entry's start-up and shows a banner if it throws                    |
| `pageError.ts`    | `showPageError(title, error)` — the visible page-level failure banner                               |

> `KeyboardManager` and its pure `LatchedToggle` state machine live in `ts/input/`
> — they are cross-cutting input utilities outside the Atomic Design tree (used
> by both UI molecules and domain logic). See [Keyboard.md](Keyboard.md) for
> details.

**Molecule-level components:**

| Module                            | Tag                        | Responsibility                                                                                                                        |
| --------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `toolRail.ts`                     | —                          | `ToolRail` — the rail buttons of a host: one menu open at a time, `sync()` hides the button of an empty menu                          |
| `resizableCard.ts`                | —                          | `ResizableCard` — a card fixed at its top-right corner: a drag handle and a Larger / Smaller button                                   |
| `panelTabs.ts`                    | —                          | `PanelTabs` — the tabs of a side panel: one `[data-tab-panel]` section open at a time                                                 |
| `menuRow.ts`                      | —                          | `menuRowContent(icon, name, hint)` — the inside of a menu row                                                                         |
| `sidePanelParts.ts`               | —                          | What the side panels share: `statCellHtml`, `panelTabHtml`, `panelSwitchHtml` + `PanelSwitch`, `carPendingHtml` + `CarPendingNotice`  |
| `modeControls.ts`                 | —                          | `ToolbarModeControls` — border/tracking/viewport modes + best-pool track-car index                                                    |
| `numInputRow.ts`                  | —                          | `numInputRowHtml`, `wireNumInputRows`, `readNumInput` — the labelled number input with +/- buttons and its one reader                 |
| `carConfigForm.ts`                | —                          | The car-configuration form: field table, `carConfigFieldsHtml`, `CarConfigForm` (`read` / `write` / `setLocked`), `parseHiddenLayers` |
| `carConfigPanel.ts`               | —                          | `CarConfigPanel` — the collapsible inline car-config section of a side panel (the shared form + chip summary)                         |
| `previewSimulator.ts`             | `<preview-simulator>`      | Landing-page canvas shell: owns the canvas and a `ResizeObserver`, runs an engine the page injects                                    |
| `worldLayersToolbar.ts`           | `<world-layers-toolbar>`   | Per-layer visibility toggles + `regenerate` Regenerate + `heatmap` overlay toggle                                                     |
| `worldLayersToolbarTemplate.ts`   | —                          | HTML template for the layers toolbar                                                                                                  |
| `layoutToolbar.ts`                | `<layout-toolbar>`         | Large view, camera/network/minimap/panel visibility                                                                                   |
| `layoutToolbarTemplate.ts`        | —                          | HTML template for the layout toolbar                                                                                                  |
| `animationLoopToolbar.ts`         | `<animation-loop-toolbar>` | Play/pause, elapsed time, FPS (the render interval is shown in the Settings menu)                                                     |
| `animationLoopToolbarTemplate.ts` | —                          | HTML template for the animation loop toolbar                                                                                          |
| `shortcutsToolbar.ts`             | `<shortcuts-toolbar>`      | Per-page keyboard-shortcut indicators (momentary flash + click-latch toggles)                                                         |
| `shortcutsToolbarTemplate.ts`     | —                          | HTML template for the shortcuts toolbar                                                                                               |
| `editorToolbar.ts`                | `<editor-toolbar>`         | Editor-mode buttons (Graph, Marking, Stop, Start, Light, etc.)                                                                        |
| `phoneNav.ts`                     | `<phone-nav>`              | The bottom navigation of a phone; its height is what the map leaves free                                                              |
| `timeChart.ts`                    | `<time-chart>`             | One number over the hours of a day, as a line that can be read point by point                                                         |
| `editorToolbarTemplate.ts`        | —                          | HTML template for the editor toolbar                                                                                                  |

**Organism-level panels:**

| Module                                | Tag                             | Responsibility                                                                                                 |
| ------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `trainingPanel.ts`                    | `<training-panel>`              | Training view: stats, pool table, parameter and car-config inputs (state is `TrainingSession`)                 |
| `trainingPanelTemplate.ts`            | —                               | HTML template for the training panel                                                                           |
| `trainingInitModal.ts`                | `<training-init-modal>`         | Training init modal (params + car config + brain source)                                                       |
| `trainingInitModalTemplate.ts`        | —                               | HTML template for the init modal                                                                               |
| `humanTrainingPanel.ts`               | `<human-training-panel>`        | Human backpropagation training info display                                                                    |
| `humanTrainingPanelTemplate.ts`       | —                               | HTML template for the human-training panel                                                                     |
| `humanTrainingConfigModal.ts`         | `<human-training-config-modal>` | Car config modal for human backprop mode                                                                       |
| `humanTrainingConfigModalTemplate.ts` | —                               | HTML template for the config modal                                                                             |
| `trafficPanel.ts`                     | `<traffic-panel>`               | Live Traffic side panel: spawn, per-car list, brain                                                            |
| `trafficPanelTemplate.ts`             | —                               | HTML template for the traffic panel                                                                            |
| `rushHourPanel.ts`                    | `<rush-hour-panel>`             | Rush Hour side panel: clock and counters, settings, worst places, colours, speed of time, actions              |
| `rushHourPanelTemplate.ts`            | —                               | HTML template for the Rush Hour panel                                                                          |
| `rushHourExits.ts`                    | —                               | The list of city exits in the Rush Hour panel, with their cars and shares                                      |
| `rushHourComparison.ts`               | —                               | The table that sets a kept run beside the current one                                                          |
| `storePanel.ts`                       | `<store-panel>`                 | Landing-page read-only viewer/manager                                                                          |
| `storePanelTemplate.ts`               | —                               | HTML template for the store panel                                                                              |
| `worldSetup.ts`                       | `<world-setup>`                 | Frame of a page's controls: pickers, tool rail and menus, playback bar; places the other toolbars in its slots |
| `phoneSheets.ts`                      | —                               | `PhoneSheets` — opens the side panel, the tool rail and its menus as bottom sheets from `<phone-nav>`          |
| `worldSetupTemplate.ts`               | —                               | HTML template: top row, rail, menus, playback bar                                                              |
| `assetSelectors.ts`                   | —                               | `ToolbarAssetSelectors` — world/car picker popovers and file I/O binding (reads the store)                     |
| `poolTable.ts`                        | —                               | `PoolTable` — the best-pool table and status dots of the training panel (given rows + pool)                    |

The landing preview's simulation state and frame loop live in the plain
`ts/landing/previewSimulatorEngine.ts` engine (a page module). The
`<preview-simulator>` molecule only creates the canvas, delegates
activation/deactivation and responds to resize events; it knows the engine
only as the `PreviewEngine` port it exports, and `ts/landing/entry.ts` hands it
one with `setEngineFactory((canvas) => new PreviewSimulatorEngine({ canvas }))`.
A UI module therefore never imports a page module (`ALLOWED_UPWARD` in
`scripts/layers.mjs` is empty and `check:repo` keeps it so).

#### UI tiers are decided by imports

A file's tier is its folder, and the folder is checked by what the file
imports (the `local/layers` ESLint rule, source `scripts/layers.mjs`):

| Tier     | May import                                                                                                                                             |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| atom     | only other atoms                                                                                                                                       |
| molecule | atoms, molecules, and values from the math / base / domain layers — never browser storage, the store, simulation services, the view layer, an organism |
| organism | anything the layer rule allows                                                                                                                         |

A type-only import is erased, so a molecule may name a type from any lower
layer (`BorderMode` from `ts/simulation/types.ts`). No molecule reads
storage. A molecule
that needs more is an organism: move the file. That is why `worldSetup.ts`,
`assetSelectors.ts` (they read the store) and `poolTable.ts` (it compares cars
with `CarLoader`, part of the training panel) are organisms and `previewSimulator.ts` (one canvas, no imports) is a molecule.

#### Custom-element convention

Golden file: `ts/ui/organisms/trafficPanel.ts`. Checked for every element by
`tests/unit/panels/customElements.test.ts`.

- **Render once, in `connectedCallback`.** A private `#rendered` flag guards
  it, so moving or re-attaching an element keeps its DOM, state and listeners.
- **The constructor writes nothing to the element** — no `this.id`, attribute,
  class or child (lint: `no-restricted-syntax`). `document.createElement(tag)`
  throws in a browser for an element that does. An element whose CSS is keyed
  on an id sets it first thing in `connectedCallback`.
- **Outward API is `setXListener(cb)`**; inward API is plain methods taking
  data. No `onX` property setters, no `setOnX`.
- **`disconnectedCallback` removes what was registered outside the subtree**
  (`<store-panel>`: `storage` / `visibilitychange`; `<world-setup>`: the page
  click that closes its pickers; `<preview-simulator>`: its `ResizeObserver`),
  and `connectedCallback` registers it again.
- Dynamic markup only through `setHtml(el, html`…`)`.

Still open: `configureSelectors({ onWorldSelected, … })` and the modals'
`open({ onStart, onCancel })` take callbacks in an options object.

An organism is a view, not an owner of simulation state: `ts/ui/organisms/` may
name a type from `ts/simulation/genetics/` but must not load it (a `local/layers`
restriction). `<training-panel>` is the example — it renders what
`TrainingSimulator` pushes from its `TrainingSession`.

> All UI components live under `ts/ui/` following Atomic Design. `worldSetup.ts`
> is an **organism** reused by the simulator, race, Live Traffic Jam, and
> World Editor pages. Its World group exposes editor-only Save / Dispose /
> OSM-Import buttons (revealed via `showWorldEditorActions()`), and
> simulator-only groups (car, borders, tracking, debug) are hidden in the editor
> via `hideGroups(...)`. `shortcutsToolbar.ts` (molecule) is used by the World
> Editor, Live Traffic Jam, and Training Simulator pages; each page calls
> `setShortcuts(defs)` with only the keys it uses. Toggle indicators (`O`
> one-way, `R` reverse heading) are click-latchable; the owner keeps the latch
> state (effective = latched OR key-held).

> The other toolbars of a page are children of `<world-setup>` in its HTML, each
> with a `data-slot`: `layers`, `view` and `keys` go into the menus of that name,
> `playback` into the bar at the bottom. `<world-setup>` takes them out before it
> renders and puts the same elements back (`ts/ui/atoms/slots.ts`); an unknown
> slot throws. A page lists only the toolbars it has, and a menu with nothing in
> it has no rail button. The pause state and `renderInterval` are owned by
> `SimulatorShell`; the bar and the Settings menu ("Draw every N frames") are
> views of them.

> The `<world-setup>` also hosts the **Spawn Car** picker (`car` dropdown), shown
> only on the Live Traffic Jam page via `showSpawnCarPicker()`. It selects which
> stored/loaded car configuration is painted onto the road on the next click.

---

## Data Flow

### Training Loop (Per Frame)

```
Sensor.update()
    │
    ▼
rays[] ──intersect──▶ roadBorders, buildings, traffic cars (as Point[][])
    │                  (+ trafficControls for cars with sensor.stateAware)
    │
    ▼
sensorReadings[] (unified SensorReading[]: { distance, state, type, x, y })
    │   (state-aware: each ray has distance + state; legacy: readings[] only)
    │
    ▼
NeuralNetwork.feedForward(distances [+ states] + speed)
    │
    ▼
outputs[4] (binary: forward, left, right, reverse)
    │
    ▼
CarPhysics.update() ── physics update ──▶ new position/speed
                                           (angle set by Car.#applySteering() beforehand)
    │
    ▼
CarPhysics.assessDamage() ── polygon intersection ──▶ damaged?
    │                                            │
    ▼ (if borderMode === 'collision')            │
handleCollisionWithRoadBorders() ── push back    │
    │                                            │
    ▼                                            ▼
TrainingSession.updateBestCarAndPool()    car stops (dead)
    │
    ▼
fitness = distance traveled along corridor/road
```

### Generation Cycle

```
1. session.initializeCars()                                 [trainingSession.ts]
   → createCarsForTraining(count, type, config, startInfo)  [poolManager.ts]
2. applyPoolToCars(cars, pool, mutationRate)                [poolManager.ts]
   → First K cars: exact copies from pool (elitism)
   → Rest: crossover(random parent1, random parent2) + mutate(rate)
3. onCarsCreated(cars) callback → simulator refreshes borders, camera, etc.
   (cars are passed into `world.draw()` / `camera.render()` at draw time)
4. animate() loop → all cars drive simultaneously
5. Cars crash → marked damaged, stop updating (or bounce back in collision mode)
6. User action:
   - "Next Gen" (🧬) → getTopCarInfoPool() → saves top K → initializeCars()
   - "New Train" (🔄) → clears pool → initializeCars() from scratch
7. "Save" (💾) → savePoolToStorage(topK) → localStorage["bestPool"]
```

---

## Persistence Layer

### LocalStorage Keys

| Key                  | Content                                             | Format            |
| -------------------- | --------------------------------------------------- | ----------------- |
| `bestPool`           | Array of top-performing car configs with brains     | JSON `CarInfo[]`  |
| `raceCars`           | Cars loaded via the race "Load car(s)" button       | JSON `CarInfo[]`  |
| `editorWorld`        | World saved by the world editor                     | JSON world object |
| `loadedWorlds`       | User-loaded `.world` files (`{ id, name, data }`)   | JSON array        |
| `loadedCars`         | User-loaded `.car` files (`{ id, name, data }`)     | JSON array        |
| `humanTrainedCar`    | Human-backprop trained brain (single CarInfo)       | JSON `CarInfo`    |
| `store:activeWorld`  | Active store world id (`store:`/`loaded:`/`editor`) | string            |
| `store:activeCar`    | Active store car ids (multi-select)                 | JSON `string[]`   |
| `sim:worldLayers`    | Simulator per-layer visibility preference           | JSON object       |
| `editor:worldLayers` | World-editor per-layer visibility preference        | JSON object       |
| `markerThreshold`    | Phone-camera marker detection threshold             | string            |

> The legacy `world` key is migrated to `editorWorld` once on init. See
> [Save & Load](SaveLoad.md) for the full persistence schema.

> The race composes its grid from `bestPool` (read-only) + active store cars +
> `raceCars`, applying each car as-is with **no mutation** (mutation is
> training-only). The race "Load car(s)" button writes `raceCars`, never `bestPool`.

**Legacy keys** (auto-migrated to `bestPool` on first load):

| Key           | Content                             |
| ------------- | ----------------------------------- |
| `bestBrain`   | Single top-performing NeuralNetwork |
| `bestBrains`  | Array of top K networks             |
| `bestCarInfo` | CarInfo object (physics + sensors)  |

### File System (`saves/`)

The repository retains one raw OSM import fixture in this folder:
`saves/tel-aviv-osm-data.json`. World and car assets are bundled under
`store/`; user-created files are loaded manually through the file picker.

---

## HTML Entry Points

| File                       | Key Modules                                                                                       | Purpose                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `index.html`               | `ts/landing/entry.ts`                                                                             | Landing page mode selection + live preview showcase                                    |
| `simulator.html`           | Full stack + SimpleWorld + TrafficFactory + SimpleModeBehavior                                    | AI training (both modes)                                                               |
| `race.html`                | Full stack + RaceSimulator + SimulatorShell + Sound + WorldLoader + CarLoader + Controls          | All race modes via URL params                                                          |
| `world.html`               | World + Editors + Viewport + WorldLoader + OSM importer                                           | Map creation & editing                                                                 |
| `html/human-training.html` | Full stack + HumanBackpropSimulator + SimulatorShell + NetworkVisualizer + ConfigModal + Controls | Human Backpropagation training                                                         |
| `html/gallery.html`        | `ts/gallery/` exhibits + every custom element of `ts/ui/` + PreviewSimulatorEngine + StoreManager | Component gallery: one UI element at a time (`?show=<id>`); see `docs/DesignSystem.md` |

---

## Type System

### Global Interfaces (`ts/global.d.ts`)

```typescript
declare global {
  interface Window {
    /** Debug/test handle to the active simulator (used by the `?paused=1` hook). */
    __sim?: unknown;
  }
}
```

### IWorld Interface (`ts/world/types.ts`)

```typescript
interface IWorld {
  graph: Graph;
  markings: Marking[];
  roadBorders: Segment[];
  corridors: Corridor[];
  buildings: Building[];
  trees: Tree[];
  zoom?: number;
  offset?: Point;
  generateCorridor(start: Point, end: Point): void;
  draw(ctx: CanvasRenderingContext2D, options: WorldDrawOptions): void;
}

interface WorldDrawOptions {
  viewPoint: Point;
  cars?: Car[]; // Cars to render (draw-time input, not world state)
  bestCar?: Car | null; // Highlighted car drawn with its sensor rays
  showStartMarkings?: boolean;
  renderRadius?: number;
  carAlpha?: number;
  showCarNames?: boolean;
  layers?: Partial<WorldLayerVisibility>; // Per-layer visibility mask
  screenBounds?: VisibleWorldRect; // Visible world rect for viewport culling
}

// Corridor is a class in ts/world/corridor.ts (not an interface):
class Corridor {
  borders: Segment[]; // For collision detection
  skeleton: Segment[]; // For progress measurement
  openStart: boolean; // Start cap removed (open / tunnel)
  openEnd: boolean; // End cap removed (open / tunnel)
}
```

---

## Design Patterns

| Pattern                    | Usage                                                                                                    |
| -------------------------- | -------------------------------------------------------------------------------------------------------- |
| **Custom HTML Elements**   | UI panels self-contain template, DOM queries, event listeners, and public state                          |
| **Composition**            | Cars contain Sensors, Controls, and NeuralNetworks as separate objects                                   |
| **Static factory methods** | `World.load()`, `Graph.load()`, `Marking.load()` for deserialization                                     |
| **Painter's algorithm**    | 3D objects sorted by distance and drawn back-to-front                                                    |
| **Genetic pool breeding**  | Top K parents produce offspring via random crossover + mutation                                          |
| **Ray casting**            | Sensor perception and point-in-polygon containment testing                                               |
| **Envelope wrapping**      | Roads generated by wrapping graph segments in rounded polygons, then unioning                            |
| **Interface polymorphism** | `IWorld` lets TrainingSimulator/Camera work with both `World` and `SimpleWorld`                          |
| **Spatial filtering**      | Binary-search or Manhattan-distance to reduce per-car collision checks                                   |
| **Strategy pattern**       | `TrainingSimulator` delegates `update()`/`draw()` to `SimpleTrainingStrategy` or `WorldTrainingStrategy` |
| **Pure functions**         | `poolManager.ts`, `trafficFactory.ts` — stateless logic extracted from UI components                     |

---

## Design System

The project uses an **Atomic Design** CSS architecture with design tokens,
documented fully in [DesignSystem.md](DesignSystem.md). Key rules:

- **Design tokens** (`styles/tokens.css`) are the single source of truth for
  colors, typography, spacing, radii, shadows, transitions, and sizing.
- **Never use raw values** — always reference `var(--color-*)`, `var(--space-*)`,
  `var(--text-*)`, `var(--radius-*)` tokens.
- **CSS follows the same Atomic Design hierarchy** as the TS components:
  atoms → molecules → organisms → templates → pages.
- **Each page links three stylesheets**: the shared `styles/index.css`
  (tokens + atoms + molecules + organisms), its template, then
  `styles/pages/_mobile.css`.
- **Every stylesheet is in one cascade layer** named after its folder
  (`tokens, base, atoms, molecules, organisms, templates, pages`): a later
  layer overrides an earlier one with a plain selector, whatever the
  specificity. `scripts/css-layers.mjs` is the single description.

See [DesignSystem.md](DesignSystem.md) for the full token reference, file
inventory, and usage rules.

---

## Performance Considerations

The simulator is tuned to run very large populations (tens of thousands of cars)
without the physics loop stalling. Optimizations fall into three buckets:
**spatial filtering**, **allocation-free hot loops**, and **render/UI decoupling**.

### Spatial Filtering (Critical for Large Populations)

With thousands of cars, each needing ray-intersection and collision against road
borders every frame, a naive O(cars × rays × segments) is prohibitive.

| Mode   | Strategy                                                                   | Effective reduction  |
| ------ | -------------------------------------------------------------------------- | -------------------- |
| Simple | Traffic sorted by Y; binary-search for cars within ±400px                  | ~100→5 per car       |
| World  | Spatial Hash Grid broad phase + exact per-car narrow-phase distance filter | full map→~10 per car |

The world-mode grid query radius is derived from `sensor.rayLength`, so it scales
with each car's actual reach (see `updateWorldCars` in [Simulators](Simulators.md)
and the [Spatial Hash Grid](Math.md#spatial-hash-grid-tsmathspatialgridts)).

### Allocation-Free Hot Loops (GC Reduction)

Per-frame garbage was a major source of minor-GC pauses at scale. The hot paths
were rewritten to allocate nothing per car/ray/segment:

- **Sensor `#getReading`** — single pass tracking the closest offset (no per-ray
  array/`map`/spread/`find`), builds the hit point once for the winner.
- **`getIntersectionOffset`** (`ts/math/utils.js`) — number-returning intersection
  used by the sensor and `polysIntersect` (`ts/math/collision.ts`), replacing the
  `{x,y,offset}` object in boolean/offset-only contexts.
- **`polysIntersect` + AABB pre-filter** — `#assessDamage` rejects far obstacles
  with a bounding-box test before any edge math, and the 2-point border duplicate
  edge is skipped.
- **`SpatialHashGrid.query`** — index buckets + an `Int32Array` stamp for dedup,
  eliminating a per-query `Set`. Used by simulators (world mode, traffic, race)
  to pre-filter borders before passing them to `car.update()` — `CarPhysics`
  itself has no grid dependency.
- **Top-K pool selection** — `getTopAICars` picks the best `poolSize` cars in one
  partial-selection pass instead of `filter` + full `sort` of the whole
  population every frame.

### Rendering & UI Decoupling

- **Render throttle**: physics steps every animation frame, but the draw pass
  runs once per `renderInterval` frames (user-adjustable in the
  animation-loop-toolbar panel). Heavy frames no longer drag the simulation rate down — the picture
  updates less often, training throughput is unchanged.
- **No DOM queries in hot path**: toggle states (`renderInterval`, camera/visualizer/minimap
  visibility, camera debug) are cached in `#` private fields and updated via `change`/`click`
  event handlers instead of calling `querySelector()` every frame.
- **Layout resize skip-on-no-change**: `resizeSimulatorLayout` compares cached viewport
  width, panel width, inner height, and toggle states against the previous call — if nothing
  changed the function returns before any DOM write.
- **Dirty-checked stats display**: `TrainingPanelElement.renderStats` skips `.textContent` writes when the
  value hasn't changed since the last render frame, avoiding unnecessary repaints.
- **Cached localStorage reads**: `TrainingSession.storedPool()` reads `localStorage` once and
  keeps the result; it re-reads only after the session changed the stored pool.
- **Batched alpha + per-car transform**: regular cars set `globalAlpha` once for
  the whole batch and draw their sprite via a manual transform inverse instead of
  paying a `save`/`restore` pair each — removing ~2 context-state ops per car.
- **Throttled panel DOM**: the pool table (`innerHTML` rebuild) and status dots
  refresh ~4×/sec instead of every frame.
- **Viewport culling**: cars outside the visible X/Y bounds are skipped entirely.
- **Camera frustum**: triangular polygon clips world geometry before projection.
- **Mini-map**: uses a pre-scaled graph (×0.05) rather than full geometry.
- **Cached mask sprites**: pre-composited color sprites drawn with a single
  `drawImage` (see [Simulators](Simulators.md)).

> **Note:** none of these change simulation _behavior_. Brains, mutation,
> crossover, fitness, sensing results, and collision outcomes are identical —
> only speed changed. Saved `.car` brains load and run exactly as before.

---

## Code Conventions

| Convention               | Rule                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Formatting               | Prettier with `singleQuote: true`                                                                                                                                                                                                                                                                                                                                                                              |
| Class naming             | PascalCase (`NeuralNetwork`, `SimpleWorld`)                                                                                                                                                                                                                                                                                                                                                                    |
| Function/variable naming | camelCase (`createCarsForTraining`, `roadBorders`)                                                                                                                                                                                                                                                                                                                                                             |
| Private members          | `#` prefix (ES2022 private fields)                                                                                                                                                                                                                                                                                                                                                                             |
| Serialization            | `static load(info)` factory + instance `toInfo()` method                                                                                                                                                                                                                                                                                                                                                       |
| Drawing                  | Math primitives (`Point`, `Segment`, `Polygon`, `Envelope`) are pure data — their draw logic lives in `ts/rendering/` as standalone renderer functions (`drawPoint`, `drawSegment`, `drawPolygon`, `drawEnvelope`). Higher-level classes (`World`, `Car`, editors) own their own `draw(ctx, options?)` and call renderers as needed. Options are typed interfaces (`CarDrawOptions`, `WorldDrawOptions`, etc.) |
| Templates                | HTML template strings in `*Template.ts` files beside their custom element (`ts/ui/molecules/`, `ts/ui/organisms/`)                                                                                                                                                                                                                                                                                             |
| Custom elements          | `connectedCallback()` renders template, `configure()` binds                                                                                                                                                                                                                                                                                                                                                    |

---

## Reference notes

Detailed notes that used to live in `AGENTS.md`. `AGENTS.md` keeps the rule each one supports as one line; the reasoning, the names and the history are here.

### Enforced rules in full

There is no bundler, so nothing else catches these. Fix the code; do not weaken the check.

**Layers.** A module may import only its own layer and lower ones. The single source is `scripts/layers.mjs` (consumed by the `local/layers` ESLint rule and `scripts/check-repo.mjs`); this table mirrors it.

| #   | Layer    | Directories under `ts/`                                                                                  |
| --- | -------- | -------------------------------------------------------------------------------------------------------- |
| 0   | math     | `math/`                                                                                                  |
| 1   | base     | `rendering/`, `input/`, `storage/`                                                                       |
| 2   | domain   | `neural-network/`, `audio/`, `car/`, `world/` (except `world/page/`)                                     |
| 3   | view     | `viewport/`, `mini-map/`, `camera/`                                                                      |
| 4   | services | `store/`, `simulation/` (DOM-free simulation services: genetics, spatial/traffic-control grids, types)   |
| 5   | ui       | `ui/`                                                                                                    |
| 6   | pages    | `simulator/`, `landing/`, `race/`, `traffic/`, `rush-hour/`, `gallery/`, `world/page/`, every `entry.ts` |

- A new top-level directory must be added to `CLASSIFY` in `scripts/layers.mjs` (unclassified files fail the repo check). `ALLOWED_UPWARD` there is empty and `check:repo` fails if it is not: there is no tolerated upward import. When a lower module needs something from above, add a port in the lower layer and inject the implementation from the page (`<preview-simulator>` exports `PreviewEngine`; `ts/landing/entry.ts` hands it a `PreviewSimulatorEngine` factory).
- **UI tiers** (same rule, same source). A `ts/ui/` file's tier is its folder, checked by what it imports: an **atom** imports only atoms; a **molecule** imports atoms, molecules and VALUES from the math / base / domain layers — never browser storage, `store/`, `simulation/`, the view layer or an organism (a type-only import from a lower layer is fine); an **organism** imports anything the layer rule allows. A molecule that needs more is an organism — move the file, do not widen the rule.
- **Views do not load the training logic.** A `ts/ui/organisms/` file may name a TYPE from `ts/simulation/genetics/` but must not value-import it (a `valueOnly` entry of `RESTRICTIONS` in `scripts/layers.mjs`; atoms and molecules are already kept out by the tier rule). The panel shows what it is given and reports through listeners; the simulator drives the `TrainingSession`.
- **Explicit type imports.** `import type` for anything used only as a type (`consistent-type-imports` + `verbatimModuleSyntax`). What is left in the import list is exactly what the browser loads. `import { type X }` alone is banned (it still emits a side-effect import).
- **No bare specifiers** in `ts/` — nothing resolves them in the browser.
- **No runtime import cycles** (`check:repo`). Type-only cycles are fine.
- **Lint guards** (`no-restricted-syntax` / `no-restricted-globals` in `eslint.config.mjs`): no TypeScript `private` keyword; no raw `keydown`/`keyup`/`touch*` listeners outside the documented exception files; no HTML-string DOM writes (`innerHTML`, `insertAdjacentHTML`) outside `ts/ui/**`, and inside it no markup built from data by hand (an interpolated template, `.map().join()`, `+`/`+=`) — use `setHtml(el, html`…`)` from `ts/ui/atoms/html.ts`; no `localStorage` outside `ts/storage/localStore.ts`; no `requestAnimationFrame`/`cancelAnimationFrame` outside `ts/rendering/frameLoop.ts` (two documented exceptions: the webcam sampling loop in `ts/car/controls/cameraControls.ts` and the scroll-driven frames in `ts/landing/landingPreview.ts`); no side-effect import (`import './x.js'`) outside a page `entry.ts`; no ambient `declare const` for an element id; no attribute, class or child write in the constructor of a class that extends `HTMLElement`.
- **Compiler** (`tsconfig.json`): `noImplicitOverride`, `noUnusedParameters` (prefix with `_`), `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noEmitOnError`, `types: []` (no Node types in browser code). Tests are type-checked too, by `tsconfig.test.json`.
- **Repo invariants** (`scripts/check-repo.mjs`): each page has `<meta charset>` first, the preload of the self-hosted UI font and nothing from another origin, and exactly one module entry whose `ts/` source exists; no raw colours outside `styles/tokens.css`; backticked repo paths in `AGENTS.md`/`README.md`/`docs/` must exist; `store/manifest.json` describes the bundled world and car files as they are (after changing one: `npm run store:manifest`). Raw font sizes, selectors defined in more than one stylesheet, and `#id` selectors in `styles/atoms/` / `styles/molecules/` are frozen in `scripts/check-repo.baseline.json`: a new one fails, and after fixing one run `npm run check:repo -- --update-baseline`.
- **Complexity** (`tests/unit/benchmark/complexity.test.ts`): the per-import routines must grow near-linearly in operation count (4× the roads → at most ~8× the pairwise calls).

### UI component hierarchy (`ts/ui/`)

```
ts/
  input/                ← cross-cutting input handling: keyboardManager.ts (decoupled via ToolbarUpdater),
  │                         types.ts (ShortcutBinding, KeyboardBindingManager port), latchedToggle.ts,
  │                         pointerGestures.ts, simulatorShortcuts.ts, viewShortcuts.ts
  ui/
    atoms/                ← smallest building blocks: appIcon.ts, iconRegistry.ts, tooltip.ts, html.ts,
    │                         dom.ts (checked page lookups), breakpoint.ts, slots.ts, bootPage.ts, pageError.ts,
    │                         clockText.ts
    molecules/            ← compound components: toolRail, panelTabs, sidePanelParts, resizableCard, menuRow, shortcutsToolbar,
    │                         worldLayersToolbar, editorToolbar, phoneNav, layoutToolbar, animationLoopToolbar,
    │                         modeControls, numInputRow, carConfigForm, carConfigPanel,
    │                         generationProgress, previewSimulator, timeChart
    organisms/            ← full feature panels: trainingPanel (+ poolTable), trainingInitModal,
                             humanTrainingPanel, humanTrainingConfigModal, trafficPanel, rushHourPanel, storePanel,
                             worldEditorPanel, worldSetup (+ assetSelectors), phoneSheets
```

- **Templates live beside their element.** Every `*Template.ts` sits in the same `ts/ui/molecules/` or `ts/ui/organisms/` folder as the custom element that consumes it (e.g. `ts/ui/organisms/trafficPanelTemplate.ts`). Do not create `templates/` folders under domain directories (`ts/traffic/`, `ts/simulator/…`).

- **Atoms**: the smallest pieces (`<app-icon>`, the `html` tag, checked lookups). They import only other atoms.
- **Molecules**: single-purpose compound UI (custom elements and their helpers) that needs no data access — see "UI tiers" under Enforced rules for what they may import.
- **Organisms**: feature panels that read the store, stored data or simulation services.
- **Styles of the two reusable tiers carry no `#id` selector.** `styles/atoms/` and `styles/molecules/` still hold 53 of them, frozen in `scripts/check-repo.baseline.json` (`css-id-selector`): a new one fails `check:repo`; style by tag name or class.
- **Custom-element convention** (golden file `ts/ui/organisms/trafficPanel.ts`; checked for every element by `tests/unit/panels/customElements.test.ts`):
  - Render once, in `connectedCallback`, behind a private `#rendered` flag — connecting an element again keeps its DOM, state and listeners.
  - The constructor writes nothing to the element (no `this.id`, attribute, class or child): `document.createElement(tag)` throws in a browser otherwise. An element whose CSS is keyed on an id sets `this.id` first thing in `connectedCallback`.
  - Outward API is `setXListener(cb)`; inward API is plain methods taking data. No `set onX` property setters and no `setOnX`. (Still open: `configureSelectors({...})` and the modals' `open({ onStart, onCancel })` take callbacks in an options object.)
  - Anything registered outside the element's own subtree (`window`, `document`, an observer) is registered in `connectedCallback` and removed in `disconnectedCallback`.
  - A test must construct the element with `new Class()` or assert `instanceof Class`: a class imported only for a type cast is elided, the module never loads, and `document.createElement(tag)` returns a plain `HTMLElement`.
- **One car-config form:** `ts/ui/molecules/carConfigForm.ts` holds the field table, `carConfigFieldsHtml({ prefix, layout })`, and `CarConfigForm` (`read(): CarInfo`, `write(info)`, `setLocked`). The training panel and human-training panel (through `CarConfigPanel`, prefix `car`) and the two start dialogs (`tiCar`, `htcCar`) all use it; do not read or write a car field anywhere else. Every number goes through `readNumInput` (`numInputRow.ts`): empty or not a number → the default; a typed 0 is kept only where the input's `min` allows it (0 AI cars, 0 ray offset). `inferHiddenLayers(brain)` lives in `ts/neural-network/topology.ts`.
- All custom elements are defined in `ts/ui/`; non-UI logic stays in domain directories (`ts/simulator/`, `ts/store/`, etc.)

### Math-layer type isolation

`ts/math/heatmapGrid.ts` defines a local `VehiclePosition` interface instead of importing the `Car` type. Pure-math files must not import from `car/`, `rendering/`, or `neural-network/`.

### Domain types isolation

`BorderMode` and `LayoutMode` types are defined in `ts/simulation/types.ts` (shared domain types file). `EditorType` is defined in `ts/world/types.ts` (it is a world-editor domain type, consumed by the world layer and the editor toolbar molecule). UI molecules (`modeControls.ts`, `layoutToolbar.ts`, `editorToolbar.ts`) import these types rather than defining them, preventing upward FSD imports from domain logic to UI molecules. Add new shared domain types to the appropriate domain layer's types file, not in UI files.

### Escaping `html` tag

`ts/ui/atoms/html.ts` exports `html` (tagged template that escapes every interpolation unless it is itself `SafeHtml`, arrays included), `setHtml(el, safe)` (the only place data reaches `innerHTML`), and `trustedHtml(markup)` (for markup that is a constant of this codebase, e.g. the icon registry). Plain `el.innerHTML = X` is only for a static string or a template constant. Components take data, not markup: e.g. `HumanTrainingPanelElement.setBrainInfo(layers: BrainLayerInfo[])`.

### Page contract — checked lookups, `bootPage`, no dead imports

a page's HTML is a contract TypeScript cannot see. `ts/ui/atoms/dom.ts` exports `requireElement(tag, Class)`, `optionalElement(tag, Class)` and `requireById(id, Class)`: each throws a message naming the missing tag/id, or the element that is present but not an instance of `Class` (not registered). The class is a VALUE import, which `tsc` cannot elide, so the module that calls `customElements.define` loads because the element is used — never write `document.querySelector('some-tag') as SomeElement` with an `import type`. `SimulatorPageHost` (`ts/simulator/views/simulatorPageHost.ts`) holds the four canvases and shared toolbars of a simulator page this way (`animationLoopToolbar` and `worldLayersToolbar` are `null` on a page that does not declare them — the race page has no loop toolbar). Every `entry.ts` is `void bootPage(async () => { … })` (`ts/ui/atoms/bootPage.ts`): a throw during start-up shows a visible banner (`showPageError` in `ts/ui/atoms/pageError.ts`, styled by `styles/atoms/_page-error.css`) instead of a blank page. An entry's only side-effect imports are the two page-wide atoms (`appIcon.js`, `tooltip.js`) and an element the HTML declares but no code uses (the landing page's `<store-panel>`), each with a comment saying why; everywhere else a side-effect import is a lint error.

### One frame loop

`FrameLoop` (`ts/rendering/frameLoop.ts`, base layer) is the only module that schedules animation frames. `new FrameLoop({ step, render, onError })`: `start()`/`startNow()` are idempotent (never a second chain of frames), `stop()`, nestable `suspend()`/`resume()` (`step` does not run while suspended, `render` does), and a throw from `step` or `render` stops the loop, is kept in `error` and handed to `onError`. `SimulatorShell`, `WorldEditor` and `PreviewSimulatorEngine` compose it; the shell and the editor report through `showPageError`, the decorative landing preview logs and stays stopped. Pacing state is a plain `LoopState` (`paused`, `renderInterval`, `elapsedFrames`) owned by the shell — `<animation-loop-toolbar>` is a view: it shows the state it is given (`setPaused`, `setRenderInterval`, `setElapsedFrames`, `recordFrame`) and reports clicks through listeners (`setPauseToggleListener`, `setRenderIntervalListener`, `setResetTimeListener`). The shell's `setPaused()`/`togglePause()`/`pause()`/`isPaused()` are the API; a page may run without the toolbar.

### `WorldItemsRenderer` collaborator

Decorative-item rendering (flat placeholder outlines + distance-sorted pseudo-3D buildings/trees) is extracted from `World.draw()` into `WorldItemsRenderer` (`ts/world/worldItemsRenderer.ts`), following the same collaborator pattern as `WorldSignageRenderer`/`WorldBridgeRenderer`/`WorldRoadMarkingsRenderer` (constructed once by `World`, receives explicit params via `WorldItemsDrawOptions` — including `flatRoofs` from `buildingSource === 'osm'` — never calls back into `World`). Culls/sorts by cached footprint/canopy centroid (O(1)), not `Polygon.distanceToPoint`.

### Single-lane road markings

`WorldRoadMarkingsRenderer.#drawSimpleLaneMarkings` (`ts/world/worldRoadMarkingsRenderer.ts`) skips all center-line drawing when `laneCount <= 1` (prevents a dashed center line from making a 1-lane road look like 2 lanes). One-way arrows are still drawn via `WorldSignageRenderer.drawOneWayArrows`.

### Road signage placement

`ts/world/roadSignage.ts` is a pure-placement module (no canvas/DOM) that computes street-name labels (connected same-name segments grouped into street polylines, labels evenly spaced ~`STREET_LABEL_SPACING_PX` = 1000 px apart, min 1 per street, angles normalized upright, nudged/skipped within `LABEL_SIGN_AVOID_RADIUS_PX` = 100 px of a sign; display name chosen by the **signage display-language preference** — `ts/world/signageLanguage.ts`, values `native | en | he | ar | ru`, default `native`, persisted to `localStorage` under `sim:signageLanguage`; resolver prefers the chosen language then falls back `name` → `nameEn` → `nameHe` → `nameAr` → `nameRu`, grouping by the RESOLVED name), speed-limit signs (only at nodes where incident `maxSpeed` values change, offset `SPEED_SIGN_NODE_OFFSET_PX` = 60 px into each affected segment, plus one fallback sign per isolated uniform-limit zone), road shield signs (segments with `ref` tag grouped by ref into connected walks, badges spaced ~`ROAD_SHIELD_SPACING_PX` = 2000 px apart, colored by `highwayType`), and exit destination signs (green gantry signs on `_link` segments with `destination` tag, placed at the higher-tier endpoint). Rendering lives in the `WorldSignageRenderer` collaborator (`ts/world/worldSignageRenderer.ts`, Layer 2, canvas only in `draw*` methods), which owns the placement caches `#signageCache`, `#shieldCache`, and `#exitSignCache` keyed by the graph revision passed to each `draw*` call (the street-label cache key additionally folds the active `getSignageLanguage()` so a language change invalidates it) and exposes `drawRoadNames`/`drawSpeedLimits`/`drawRoadShields`/`drawExitSigns`/`drawOneWayArrows` (each takes `(ctx, graph, graphRevision, zoom?)` and applies the `MIN_SIGNAGE_ZOOM` early-return guard). `World` holds a `#signageRenderer` instance and delegates from `World.draw()` at the same call order; the pure placement math still lives in `roadSignage.ts`/`oneWayArrows.ts`. `Graph.hash()` folds every segment metadata field, so in the editor a metadata edit changes the hash, `syncGraphRevision()` bumps the revision, and the signage caches are rebuilt.

### One-way arrow placement

`ts/world/oneWayArrows.ts` is a pure-placement module (no canvas/DOM) that computes chain-aware one-way arrow positions using the shared walk helpers in `ts/world/streetWalk.ts` (extracted from `roadSignage.ts` — `WalkPiece`, `sharesEndpoint`, `buildConnectedComponents`, `orderSegmentWalk`). Connected one-way segments are chained into walks and arrows are spaced evenly (~`ONE_WAY_ARROW_SPACING_PX` = 200 px) along the total chain instead of per-segment. Arrows draw as a shaft line + filled triangular head via a single `WorldSignageRenderer.drawOneWayArrows()` pass after lane markings, cached in the renderer's `#oneWayArrowCache` keyed by the graph revision.

### Road-type draw order

`ts/world/roadTiers.ts` centralises a `HIGHWAY_TIER_RANK` table (motorway=9 → track=1, unknown/hand-drawn=0) and exports `sortEnvelopesByTier()` for stable ascending-rank sorting. `World` caches the sorted copy in `#drawOrderCache` (invalidated by a graph-revision change and reset in `generate()`). Asphalt fills draw tier-sorted so higher-class roads paint on top at overlaps; white borders, lane markings, one-way arrows, and signage stay globally on top.

### Bridge shadows & lane-markings skip

Bridge shadow/deck rendering lives in the `WorldBridgeRenderer` collaborator (`ts/world/worldBridgeRenderer.ts`), and lane/parking-lane rendering lives in the `WorldRoadMarkingsRenderer` collaborator (`ts/world/worldRoadMarkingsRenderer.ts`) — extracted from `World` alongside `WorldSignageRenderer`, following the same pattern (a collaborator instantiated once by `World`, receiving the tier-sorted envelope list or segments as explicit parameters rather than calling back into `World`). `World` holds `#roadMarkingsRenderer`/`#bridgeRenderer` fields and calls them from `draw()` at the same call sites/order as before. `WorldBridgeRenderer.drawShadows()` draws a drop-shadow for every envelope where `seg.bridge === true`, offset [4,6]px at `rgba(0,0,0,0.3)`, using the tier-sorted draw order so higher-tier bridges cast shadows on lower-tier roads. All bridge shadow polygons are accumulated into a **single path and filled once** — combining sub-paths in one `fill()` keeps overlaps (e.g. where two connected bridge segments' rounded end-caps meet) at a uniform 30% instead of stacking into a darker circle. Called before road borders but after asphalt fills. `WorldBridgeRenderer.drawDetails()` likewise paints the concrete deck overlay (`rgba(210,210,200,0.15)`) as a single combined path across all bridge envelopes for the same reason (its per-segment parapets/guardrails/joints are still drawn individually as lines). `WorldRoadMarkingsRenderer.drawLaneMarkings()` skips any segment where `seg.laneMarkings === false` (from OSM `lane_markings=no` tag) — no center line, no dividers, no arrows on that segment.

### `utils.ts` split

functions moved to `math/collision.ts` (`polysIntersect`, `nearestEdgeOffset`), `math/worldUnits.ts` (world-unit conversions like `WORLD_PIXELS_PER_METER`, `pxPerFrameToKmh`, `formatElapsedTime`), `math/color.ts` (`getRGBA`, `getRandomColor`), `math/serialization.ts` (`safeJsonParse`, `stripFileExtension` — pure helpers, so they live in the math layer and are importable from every layer without an upward import into `store/`). The legacy `utils.ts` barrel at the root of `ts/` has been removed — all consumers import directly from the source modules. `nearestEdgeOffset` is the shared ray-edge intersection utility used by both `sensorRaycaster.ts` and `sensor.ts` (no duplicate logic).
