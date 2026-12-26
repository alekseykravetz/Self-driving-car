# Simulators & Training Environments

The project provides multiple simulation environments for training and testing autonomous cars. Training is run by a DOM-free `TrainingSession`; the `<training-panel>` custom element is its view.

---

## Simulator Shell (`ts/simulator/core/simulatorShell.ts`)

Every canvas-based simulator shares the same non-domain scaffolding: four
canvases, a viewport/camera/mini-map, the shared world-setup / layout-toolbar /
animation-loop-toolbar panels, responsive layout, the neural-network visualizer,
and a render-throttled animation loop. That scaffolding lives in one reusable
abstract base class, `SimulatorShell`, so each concrete simulator only writes its
own behaviour.

Toolbar and panel element references are carried by a lightweight
`SimulatorPageHost` object (`ts/simulator/views/simulatorPageHost.ts`), created
once per page and injected into the shell's constructor. This decouples the shell
from page-specific DOM queries.

```typescript
class SimulatorPageHost {
  readonly toolbarPanel: WorldSetupElement;
  readonly layoutToolbar: LayoutToolbarElement;
  readonly animationLoopToolbar: AnimationLoopToolbarElement;
  readonly worldLayersToolbar: WorldLayersToolbarElement | null;
}

abstract class SimulatorShell {
  // Owned scaffolding (protected, available to subclasses)
  protected gameCanvas / gameCtx;
  protected networkCanvas / networkCtx;
  protected miniMapCanvas;
  protected cameraCanvas / cameraCtx;
  protected viewport: Viewport | null;
  protected miniMap: MiniMap | null;
  protected camera: Camera | null;
  protected toolbarPanel: WorldSetupElement;
  protected layoutToolbar: LayoutToolbarElement;

  constructor(gameCanvas, networkCanvas, miniMapCanvas, cameraCanvas, host?: SimulatorPageHost);

  // Shared helpers
  protected resizeLayout(): void;                       // responsive multi-panel resize
  protected drawNetworkVisualizer(time, brain): void;   // gated by the visualizer toggle
  recordHeatmap(cars: Car[]): void;                     // gated by the `heatmap` overlay toggle (no-op when off)
  drawHeatmap(visible: VisibleWorldRect): void;          // colour overlay, culled to the frame's rectangle
  resetHeatmap(): void;                                 // clear counters (restart / world change / toggle off)
  protected animate(time: number): void;                // render-throttled RAF loop

  // Subclass hooks
  protected abstract update(): void;        // per-frame physics/state step
  protected abstract draw(time: number): void;  // per-render draw pass
  protected isPaused(): boolean;            // default: never paused
  protected onPausedRender(): void;         // default: no-op
}
```

### Responsibilities split

| Concern                                       | Owner             |
| --------------------------------------------- | ----------------- |
| Canvases + 2D contexts                        | `SimulatorShell`  |
| Viewport / camera / mini-map references       | `SimulatorShell`  |
| Toolbar + layout-toolbar panel wiring         | `SimulatorShell`  |
| Responsive layout + mobile defaults           | `SimulatorShell`  |
| Network visualizer rendering                  | `SimulatorShell`  |
| Spatial heatmap grid + renderer               | `SimulatorShell`  |
| Render-throttled frame loop (`FrameLoop`)     | `SimulatorShell`  |
| World loading, car physics, spawning, fitness | Concrete subclass |

### Animation loop contract

The shell composes one `FrameLoop` (`ts/rendering/frameLoop.ts` — the only
module allowed to call `requestAnimationFrame`). `animate()` starts it and is
idempotent: calling it on a running shell does nothing. Each frame the loop
calls the shell's step (`update()`, unless `isPaused()`) and then its render
half, which runs the heavier `draw()` pass only on render frames. While paused,
render frames call `onPausedRender()` instead of `update()`. Subclasses call
`this.animate(0)` once at the end of their constructor to start the loop.

Pacing state lives in the shell's `loopState` (a plain `LoopState`: `paused`,
`renderInterval`, `elapsedFrames`), not in a DOM element. `setPaused()`,
`togglePause()` and `isPaused()` are the pause API; `<animation-loop-toolbar>`
only shows that state and reports clicks back, so a page without the toolbar
(the race page) runs the same loop.

**Real-time pacing (opt-in).** By default the loop steps the simulation once
per animation frame, so a 144 Hz display runs the world 2.4× as fast as a
60 Hz one. That is fine for training (faster is better) and wrong where a
person drives. `RaceSimulator` and `HumanBackpropSimulator` call the shell's
`useRealTimePacing()`, which is `loop.setStepRate(SIMULATION_FPS)`: the loop
then owes `elapsed / (1000 / 60)` steps per frame. A frame that owes none is
skipped whole (no step, no draw); a frame after a hitch runs at most
`MAX_CATCH_UP_STEPS` (3) and drops the rest, so a background tab does not
fast-forward. A frame within 10 % of one step counts as exactly one, so a
60 Hz display steps once per frame as before. `elapsedFrames` counts steps,
so the race clock is real seconds on any display.

**Repeatable runs.** `html/simulator.html?seed=<n>` (an unsigned integer)
builds one `mulberry32(n)` stream and hands it to the `TrainingSession` (first
brains, crossover, mutation) and, in simple mode, to the traffic rows. Without
the parameter everything uses `Math.random` as before. The stream is consumed
in simulation order, so two runs agree only while their inputs agree (same
world, cars, settings, and no keyboard car).

**Opening a world.** Each simulator entry awaits `host.prebuildActiveWorld()`
before constructing its simulator, and a world picked from the toolbar goes
through `switchWorld(raw, apply)`; both build the world in time slices behind
`<generation-progress>` (see [Performance.md](Performance.md)).

**Errors are contained.** If `update()` or `draw()` throws, the loop stops, no
further frame is scheduled, and the page shows a banner
("The simulator stopped on an error", via `showPageError`) instead of a
silently frozen canvas. `pause()` (the `?paused=1` test hook) stops the loop
and repaints once.

### Blocking modal pause pattern

A DOM modal covering the canvas does not stop the frame loop by itself, and
heavy population physics / world+minimap+camera redraw / DOM-heavy panel
refresh would starve the main thread and lag the modal's own inputs.
`TrainingInitModalElement` (`TrainingSimulator`) and
`HumanTrainingConfigModalElement` (`HumanBackpropSimulator`) are the two real
blocking modals in the app; both use the shell's one mechanism:

- `this.setModalOpen(true)` right before `modal.open({...})`
- `this.setModalOpen(false)` inside both the `onStart` and `onCancel` callbacks passed to `open()`

`setModalOpen` maps to `FrameLoop.suspend()` / `resume()`: while the modal is
open no `update()`, `draw()` or `onPausedRender()` runs — a frame only keeps
the canvas layout sized. It is a boolean rather than a counter because a modal
can be re-opened from the keyboard while it is already open; one close must
release it. A new blocking modal uses the same two calls — do not add a
private flag with `isPaused()`/`draw()` overrides.

Traffic/Race simulators have no blocking modals and are unaffected; their live
panels already do per-row diffed DOM writes so no throttle is needed there.

### Animation Loop Toolbar (`ts/ui/molecules/animationLoopToolbar.ts`)

The `<animation-loop-toolbar>` custom element provides real-time controls and monitoring:

**Features:**

1. **Play/Pause Toggle**

   - Pauses and resumes the simulation
   - Respects pause state for time tracking
   - Shared across all SimulatorShell pages

2. **Render Interval Throttle** (Settings menu → "Draw every N frames")

   - Controls how many animation frames pass between renders
   - Physics always runs at full 60 FPS; only draw pass is throttled
   - Higher values = more frames skipped = faster simulation with choppier visuals
   - Useful for speeding up training without affecting physics accuracy
   - Set in `<world-setup>` (`setRenderIntervalListener`); the toolbar's own field
     is hidden and follows. A `change` is reported to the shell, which
     keeps it in `loopState.renderInterval` — no DOM read in the frame loop.

3. **Elapsed Simulation Time** (HH:MM:SS)

   - Displays time since simulation started
   - Only counts frames when simulation is running
   - The reset button (`restart`) clears the counter
   - Based on `SIMULATION_FPS = 60` constant (see Units.md)

4. **Rendering FPS Counter** (0-60 fps)
   - Shows actual rendering frames per second
   - Reflects the effect of `renderInterval`
   - Measured using `performance.now()`, updates once per second
   - Example: `renderInterval = 60` shows ~1 FPS (only 1 of 60 frames rendered visually)

**Code interface:**

```typescript
// A view: it holds no simulation state. The shell owns `LoopState`.
class AnimationLoopToolbarElement extends HTMLElement {
  // Show state (called by the shell)
  setPaused(paused: boolean): void;
  setRenderInterval(interval: number): void; // clamped to [1, 10]
  setElapsedFrames(frames: number): void;
  recordFrame(isRenderFrame: boolean = false): void; // FPS counter only

  // Report user input (wired by the shell)
  setPauseToggleListener(listener: () => void): void;
  setRenderIntervalListener(listener: (interval: number) => void): void;
  setResetTimeListener(listener: () => void): void;
}
```

### Subclasses

| Class                    | File                                                   | Page                   |
| ------------------------ | ------------------------------------------------------ | ---------------------- |
| `TrainingSimulator`      | `ts/simulator/training/trainingSimulator.ts`           | `/html/simulator`      |
| `TrafficSimulator`       | `ts/simulator/traffic/trafficSimulator.ts`             | `/html/traffic`        |
| `RushHourSimulator`      | `ts/simulator/rushHour/rushHourSimulator.ts`           | `/html/rush-hour`      |
| `RaceSimulator`          | `ts/simulator/racing/raceSimulator.ts`                 | `/html/race`           |
| `HumanBackpropSimulator` | `ts/simulator/humanTraining/humanBackpropSimulator.ts` | `/html/human-training` |

---

## Training session and panel

Training state and training UI are two objects:

| Object                 | File                                         | Owns                                                                                                              |
| ---------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `TrainingSession`      | `ts/simulation/genetics/trainingSession.ts`  | The population, best car, best pool, generation counter, max distance, the genetic step, the stored pool. No DOM. |
| `TrainingPanelElement` | `ts/ui/organisms/trainingPanel.ts`           | The `<training-panel>` view: stats, pool table, status dots, the training-parameter and car-config inputs.        |
| `TrainingSimulator`    | `ts/simulator/training/trainingSimulator.ts` | Creates the session, wires the panel's listeners to it, and pushes stats and pool rows into the panel each frame. |

The panel imports nothing from `ts/simulation/genetics/` except types — the
`local/layers` lint rule (source: `scripts/layers.mjs`) rejects a value import —
so a UI change cannot alter the genetic algorithm, and the session is unit-tested
in plain Node (`tests/unit/simulation/genetics/trainingSession.test.ts`).

Other elements on the page:

| Element                       | Tag                        | Responsibility                                                          |
| ----------------------------- | -------------------------- | ----------------------------------------------------------------------- |
| `AnimationLoopToolbarElement` | `<animation-loop-toolbar>` | Play/pause, render throttle, time display, FPS counter                  |
| `WorldSetupElement`           | `<world-setup>`            | Border mode, tracking mode, world/car loading                           |
| `LayoutToolbarElement`        | `<layout-toolbar>`         | Large view, and camera / visualizer / mini-map / side-panel switches    |
| `ShortcutsToolbarElement`     | `<shortcuts-toolbar>`      | Per-page keyboard-shortcut indicators (momentary + click-latch toggles) |

### `TrainingSession`

```typescript
interface TrainingSettings {
  carCount: number;
  poolSize: number;
  mutationRate: number;
  idleRange: number;
}

class TrainingSession {
  constructor(options: {
    evaluateFitness: (car: Car) => number;
    getStartInfo: () => { x: number; y: number; angle: number };
    onCarsCreated?: (cars: Car[]) => void;
    settings: TrainingSettings;
    carConfig: CarInfo;
  });

  // State — read-only getters
  cars: Car[]; // the KEYS car first, then the AI population
  bestCar: Car | null;
  bestPool: Car[];
  prevPoolCars: Car[];
  iteration: number;
  maxDistancePassed: number;
  settings: Readonly<TrainingSettings>;
  carConfig: CarInfo;
  idleEnabled: boolean; // the one writable flag

  // Settings are pushed in as plain objects
  setSettings(settings: TrainingSettings): void;
  setCarConfig(carConfig: CarInfo): void;

  // Generations
  initializeCars(): void;
  nextGeneration(): void;
  newTraining(): void;

  // Per-step bookkeeping
  updateDistance(currentDist: number): void;
  updateBestCarAndPool(): void;
  poolRows(): { name: string; speed: number; fitness: number }[];

  // Stored pool
  storedPool(): CarInfo[] | null; // read once, re-read after a change
  save(selectedPoolIndices?: Iterable<number>): {
    persistFailed: boolean;
    selected: { car: Car; poolPosition: number }[];
  };
  storePool(pool: CarInfo[]): boolean;
  discardPool(): void;
}
```

### `<training-panel>`

```typescript
class TrainingPanelElement extends HTMLElement {
  // Outward: clicks and edits
  setNextGenerationListener(cb: () => void): void;
  setNewTrainingListener(cb: () => void): void;
  setSaveListener(cb: () => void): void;
  setDiscardListener(cb: () => void): void;
  setIdleToggleListener(cb: () => void): void;
  setTabChangeListener(cb: (tab: string) => void): void; // train, brain, car
  setSettingsChangeListener(cb: (settings: TrainingSettings) => void): void;
  setCarConfigChangeListener(cb: (carConfig: CarInfo) => void): void;
  setCarConfigApplyListener(cb: () => void): void; // Restart with this car
  setCarConfigUndoListener(cb: () => void): void;
  setCarConfigPending(pending: boolean): void;

  // The inputs it holds
  getSettings(): TrainingSettings;
  setTrainingParams(params: Partial<TrainingSettings>): void;
  getCarSettings(): CarInfo;
  setCarSettings(info: CarInfo): void;

  // Inward: data to show
  renderStats(stats: {
    iteration;
    alive;
    dead;
    frozen;
    maxDistance;
    bestSpeed;
  }): void;
  renderPool(view: { rows; storedPool; poolSize; carConfig }): void;
  setIdleEnabled(enabled: boolean): void;
  setPoolFloating(floating: boolean): void; // the pool card of Hide controls
  readonly selectedTab: string;
  readonly selectedPoolIndices: ReadonlySet<number>;
  clearPoolSelection(): void;
}
```

The panel wires itself in `connectedCallback`; there is no `configure()` step.

From top to bottom it shows six statistics, three tabs (**Train**: parameters
and best pool, **Brain**: the network canvas the page gives it, **Car**: the car
form) and the fixed actions (Next generation, Save, Clear, New training). What
is saved is said in words beside each status dot ("Saved 5 of 5", "Differs from
saved"), and the Train and Car tabs repeat the colour of their dot.

**Edited car.** A committed car parameter does not restart the training: it
waits in the form. While the form differs from `session.carConfig`, the Car tab
has a mark and its two buttons work: "Restart with this car"
(`#applyCarConfigBtn`, a new training) and "Undo" (`#undoCarConfigBtn`, the
running car back into the form). Next generation and Save go on with the running
car, because the pool's brains belong to it. In the start dialog a
fresh brain starts with the edited car (`freshCarConfig`); a saved pool or
selected cars keep the form locked to their own car. The notice keeps its place when nothing
waits, so that a first edit does not move the rows under the pointer onto a
button that restarts.

**Hide controls** (`#hideControlsBtn` in the playback bar) leaves the views, the
bar and the pool. `<world-setup>` hides its top row, rail and menus
(`setControlsHiddenListener`, `controlsHidden`) and shows the page's main action
in the bar (`setQuickAction`, `setQuickActionListener`: "Next gen", the same
function as `#nextGenBtn`). `TrainingSimulator` passes the state on to
`panel.setPoolFloating(on)`, which turns the panel itself into a card with the
pool table, so rows, picked rows and the open tab are kept. The card is resized
by its corner or its "Larger" button (`ResizableCard`, 230–560 × 130–560 px,
kept until the page closes). Nothing is stored: a reload shows everything.

**Freezing far cars** is one value with three views: the Idle cell of the
statistics, the Settings menu (`<world-setup>`: `setFreezeListener`,
`setFreeze`) and the start dialog. `TrainingSimulator` owns it and updates the
session and every view together. The panel's own `#idleRange` input still holds
the distance for `getSettings()`, but is hidden.

### Wiring

```typescript
// A mode strategy starts the session with what only it knows:
this.#parent.startSession({
  evaluateFitness: (car) => startInfo.y - car.y, // simple mode: distance upward
  onCarsCreated: () => {
    this.#parent.updateRoadBorders(); // rebuild corridor/borders for new cars
    this.#parent.setPaused(false); // auto-resume on new cars
  },
});

// TrainingSimulator.startSession() then:
//   1. prefills the panel from the stored pool or the selected store car
//      (resolveInitialTrainingConfig),
//   2. creates the session with the panel's settings and car config,
//   3. connects the panel's listeners to session methods.
```

Settings reach the session two ways: the panel's settings-change listener
(typing fires `input`, the +/- buttons fire `change`) keeps the per-frame values
current, and the simulator copies them from the panel right before every new
population. The car config is copied only when the training starts again
(`#takeCarFromPanel`), see "Edited car" below.

### Key Design Decisions

1. **The session generates cars** — the mode only provides fitness and the simulator the spawn pose. Car creation logic lives in one place.

2. **Two distinct restart modes:**

   - `nextGeneration()` — preserves learning (elitism + mutation)
   - `newTraining()` — generation counter back to 0, seeded from the stored pool when there is one

3. **Auto-restart on config change** — a committed car parameter calls the panel's car-config listener, which the simulator answers with a new training. This ensures the network architecture matches the sensor config from generation 0.

4. **Saving reports, the page acts** — `session.save()` returns whether the browser refused the write and which selected pool cars to download; the simulator shows the alert and calls `downloadCarFiles`.

### Genetic Algorithm Workflow

```
┌─────────────────────────────────────────────────┐
│ 1. Load pool from localStorage (bestPool key)   │
│    → If legacy keys exist: auto-migrate         │
│ 2. createCarsForTraining(N, 'AI', config, pos)  │
│ 3. applyPoolToCars(cars, pool, rate):           │
│    - First K: exact brain copies (elitism)      │
│    - Rest: mutateFromPool(brains, rate)      │
│ 4. If rayCount changed: rebuild brain arch      │
│    → New architecture: [rayCount+1, ...hidden, 4] │
├─────────────────────────────────────────────────┤
│ 5. Simulation runs...                           │
│    - Each frame: update all cars                │
│    - Track alive/dead/frozen counts             │
│    - session.updateBestCarAndPool() per frame   │
│    - Update best distance stat                  │
├─────────────────────────────────────────────────┤
│ 6. User clicks "Next Gen" (🧬):                │
│    - getTopCarInfoPool(cars, fitness, K)        │
│    - nextGeneration() → gen++ + reinitialize    │
│ 7. User clicks "New Train" (🔄):               │
│    - Opens the Training-Init modal (see below)  │
│    - On Start: apply params/config + newTraining │
│ 8. User clicks "Save" (💾):                    │
│    - savePoolToStorage(topK)                    │
└─────────────────────────────────────────────────┘
```

### Training-Init Modal

`<training-init-modal>` (`TrainingInitModalElement`,
`ts/ui/organisms/trainingInitModal.ts`) replaces the old confusing
"New Training auto-behaviour + alerts". It opens:

- **On page entry** (`context: 'entry'`) — Cancel starts training with the
  previous/default config.
- **On "New Train" (🔄)** (`context: 'new'`) — Cancel keeps the current run
  untouched.

The modal collects, prefilled with current/default values:

- **Training params** — car count, pool size, mutation rate, idle range.
- **Car config** — height, width, hidden layers, max speed, accel, friction,
  ray count / length / spread / offset, physics model (arcade/realistic).
- **Brain source** — `fresh` (discard pool), `pool` (keep stored `bestPool`), or
  `selected` (seed from the actively-selected store/loaded cars). Sources are
  enabled only when available and parameter-compatible (via `CarLoader.allParamsMatch`);
  choosing a non-`fresh` source **locks** the car-config fields to the source's
  params. Default preference order: `pool` > `selected` > `fresh`.

> **World-mode realistic-physics default.** The modal is opened with an
> `isWorldMode` flag (`true` unless the simulator was launched with
> `?mode=simple`). Whenever the `fresh` source is selected — either
> automatically (no stored pool/selected cars) or by clicking the radio — in
> world mode, the car config is refilled with `physicsModel: 'realistic'`
> (other fields at their `DEFAULT_CAR_CONFIG` values). Simple mode's fixed
> legacy road width was tuned for the constant-rate arcade feel, so `fresh` in
> simple mode is left untouched (`'arcade'`). See
> [Physics § Realistic Physics Model](Physics.md#realistic-physics-model-physicsmodel-realistic).

Start applies the params/config (`setTrainingParams` + `setCarSettings`), seeds
the pool per the chosen source, then runs `newTraining()`.

### Control Panel UI

| Control           | Type       | Range      | Purpose                                                                                             |
| ----------------- | ---------- | ---------- | --------------------------------------------------------------------------------------------------- |
| Car Count         | Number     | 0–5000     | Population per generation                                                                           |
| Pool Size         | Number     | 1–20       | Number of elite survivors                                                                           |
| Mutation Rate     | Number     | 0.001–1.0  | Randomization strength                                                                              |
| Idle Range        | Number     | 200–20000  | Freeze cars farther than this from best car                                                         |
| Save (💾)         | Button     | —          | Persist brains + car config to localStorage                                                         |
| Discard (🗑️)      | Button     | —          | Clear all saved data from localStorage                                                              |
| Pause (⏸️)        | Button     | —          | Toggle simulation pause                                                                             |
| Next Gen (🧬)     | Button     | —          | Next generation (keeps top brains + mutates)                                                        |
| New Train (🔄)    | Button     | —          | Opens the Training-Init modal (params + car config + brain source)                                  |
| Max Speed         | Number     | 1–20       | Car maximum speed (change → waits for a restart)                                                    |
| Accel             | Number     | 0.001–1    | Car acceleration (change → waits for a restart)                                                     |
| Friction          | Number     | 0.001–0.5  | Car friction (change → waits for a restart)                                                         |
| Width             | Number     | 10–100     | Car body width (change → waits for a restart)                                                       |
| Height            | Number     | 20–150     | Car body height (change → waits for a restart)                                                      |
| Rays              | Number     | 1–20       | Sensor ray count (change → waits for a restart)                                                     |
| Ray Len           | Number     | 50–500     | Sensor ray length (change → waits for a restart)                                                    |
| Ray Spread        | Number     | 0.1–6.28   | Sensor angular spread (change → waits for a restart)                                                |
| Ray Offset        | Number     | -3.14–3.14 | Sensor angular offset (change → waits for a restart)                                                |
| Realistic Physics | Checkbox   | —          | Toggle `physicsModel` between `'arcade'` (default) and `'realistic'` (change → waits for a restart) |
| Save Car          | Button     | —          | Download best car as `.car` JSON file                                                               |
| Load Car          | File input | .car/.json | Load car config (triggers new training)                                                             |

> **Render interval** lives in the separate `<animation-loop-toolbar>` (not the
> training panel): a `1 / N frames` number input (1–10, default 2) that throttles
> the draw rate while physics keeps running every frame. Raise it to push very
> large populations (the picture jumps but the sim keeps stepping). See
> [Render Decoupling](#render-decoupling-physics-vs-draw-rate).
>
> **Panel DOM throttle.** `session.updateBestCarAndPool()` selects the pool every
> frame, but the simulator calls `panel.renderPool(...)` (pool table + status
> dots) only every `POOL_VIEW_REFRESH_INTERVAL` = 15 frames. Save and Clear force
> an immediate refresh.
>
> **Additional optimisations:**
>
> - `panel.renderStats(...)` skips `.textContent` writes when values haven't changed
>   (dirty checks on each stat field), avoiding unnecessary repaints every frame.
> - `session.storedPool()` reads `localStorage` once and re-reads only after the
>   session changed the stored pool (`save` / `storePool` / `discardPool`).

### Statistics Display

- **Generation count**: Current generation number
- **Alive / Dead / Frozen**: Car status breakdown
- **Best distance**: Maximum fitness value achieved (all-time for this session)

### Pool Statistics Table

Below the main stats, a table displays the current best pool:

| Column  | Content               |
| ------- | --------------------- |
| #       | Rank (1 = best)       |
| Name    | Pool index + 1        |
| Fitness | Current fitness value |

### Status Dots

Colored indicators on section titles showing localStorage sync state:

| Section    | Green                             | Orange                         | Red                  |
| ---------- | --------------------------------- | ------------------------------ | -------------------- |
| Storage    | `bestPool` exists in localStorage | —                              | No stored pool       |
| Pool       | Stored pool size matches config   | Pool size mismatch with config | No stored pool       |
| Car Config | Stored config matches UI controls | At least one parameter differs | No stored car config |

---

## Simple Road Simulator (Simple Mode)

### Purpose

Entry-level training environment — a straight 3-lane road with random traffic obstacles. Ideal for initial neural network evolution before testing on complex maps.

### Access

Navigate to `/html/simulator?mode=simple` (or click "Simple Road" on the landing page).

### Architecture

Simple mode reuses the `TrainingSimulator` class with a different initialization path:

```typescript
const params = new URLSearchParams(window.location.search);
this.mode = params.get('mode') === 'simple' ? 'simple' : 'world';

if (this.mode === 'simple') {
  this.#initSimpleMode(); // Creates SimpleWorld + traffic
} else {
  this.#initWorldMode(); // Loads .world file
}
```

### SimpleWorld (`ts/world/simple/simpleWorld.ts`)

A lightweight `IWorld` implementation:

```typescript
class SimpleWorld implements IWorld {
  graph: Graph; // Minimal 2-node graph (top → bottom)
  roadBorders: Segment[]; // Two vertical segments (left + right edges)
  buildings: Building[]; // Empty array (no 3D buildings)
  trees: Tree[]; // Empty array (no trees)
  corridor: null; // No pathfinding needed
  markings: Marking[]; // One synthetic Start marking
  cars: Car[];
  bestCar: Car | null;

  constructor(x: number, width: number, laneCount: number = 3);

  getLaneCenter(laneIndex: number): number; // X-coord of lane center
  getLaneCount(): number; // Number of lanes (default: 3)
  generateCorridor(): void; // No-op (no corridor in simple mode)
  draw(ctx, options: WorldDrawOptions): void; // Renders lane dividers + borders
}
```

**Road geometry:**

- Width: 180px (configurable)
- Lanes: 3 (default)
- Length: effectively infinite (top = -1,000,000, bottom = +1,000,000)
- Borders: two vertical segments at left and right edges

**Lane centers:**

```typescript
getLaneCenter(laneIndex: number): number {
  const laneWidth = this.width / this.laneCount;
  return this.left + laneWidth / 2 + laneIndex * laneWidth;
}
```

### Traffic Generation (`ts/simulator/training/modes/trafficFactory.ts`)

#### Initial Traffic (`generateInitialTraffic`)

Hardcoded 7 DUMMY cars in 4 rows:

| Row (Y)  | Occupied Lanes | Empty Lane |
| -------- | -------------- | ---------- |
| y = -100 | Lane 1         | 0, 2       |
| y = -300 | Lanes 0, 2     | 1          |
| y = -500 | Lanes 0, 1     | 2          |
| y = -700 | Lanes 1, 2     | 0          |

Each row always has at least one empty lane, ensuring a path exists.

#### Dynamic Traffic (`generateTrafficRow`)

```typescript
function generateTrafficRow(y, getLaneCenter, laneCount, startAngle): Car[] {
  // Randomly choose 1-2 lanes to block
  // Always leave at least 1 lane empty
  // Place DUMMY cars (maxSpeed: 2) in blocked lanes
}
```

### Simple Mode Update Loop (`ts/simulator/training/modes/simpleModeBehavior.ts`)

```typescript
class SimpleSimState {
  traffic: Car[];
  lastGeneratedTrafficY: number;
  simpleViewY: number;
}

function updateSimpleTraffic(state, bestCar, simpleWorld, roadBorders, startInfo): void {
  // 1. Generate new traffic rows ahead of best car (1500px lookahead)
  while (lastGeneratedTrafficY > bestCar.y - TRAFFIC_LOOKAHEAD) {
    lastGeneratedTrafficY -= TRAFFIC_ROW_GAP;  // 200px between rows
    traffic.push(...generateTrafficRow(...));
  }

  // 2. Cull traffic far behind start (don't cull based on bestCar!)
  traffic = traffic.filter(c => c.y < startY + 600);

  // 3. Update traffic cars (they drive forward at speed 2)
  for (const car of traffic) car.update(roadBorders);

  // 4. Sort by Y for binary-search spatial lookups
  traffic.sort((a, b) => a.y - b.y);
}

function updateSimpleCars(
  cars, state, roadBorders, idleEnabled, bestCar, idleRange,
): { aliveCount; deadCount; frozenCount } {
  // For each non-damaged car:
  //   - Idle (freeze) if idleEnabled and its fitness is lower than the
  //     best car's fitness by more than idleRange (fitness comparison) → frozenCount++
  //   - Otherwise: pass the 2 road borders + binary-searched nearby
  //     traffic (±400px in Y) and update
}
```

> **Idle model:** cars far from the best car are frozen, keyed off a configurable
> `idleRange` (Settings menu → "Freeze far cars"). The earlier "stuck behind traffic"
> timer (`simpleUpdateCycle` / `trafficIdleStart`) was removed in favor of this
> single range-based rule, shared with world mode.

**Key constants:**

- `TRAFFIC_LOOKAHEAD`: 1500px ahead of best car
- `TRAFFIC_ROW_GAP`: 200px between rows
- `TRAFFIC_SPEED`: 2 px/frame (DUMMY cars)

### Fitness (Simple Mode)

```typescript
evaluateFitness: (car) => startInfo.y - car.y;
```

How far upward the car traveled from start. Simple, effective for straight roads.

### UI Differences (Simple Mode)

| Element        | State      | Reason                            |
| -------------- | ---------- | --------------------------------- |
| World loader   | Hidden     | No world files in simple mode     |
| Border mode    | Hidden     | Always damage mode                |
| Mini-map       | Disabled   | No meaningful map to show         |
| Camera debug   | Hidden     | Not supported                     |
| Layout default | Camera-big | 3D view is primary in simple mode |

---

## Main Simulator — World Mode (`ts/simulator/training/trainingSimulator.ts`)

### Purpose

Full-featured training environment using custom world maps with roads, buildings, intersections, and defined training corridors.

### Initialization Flow

```
1. Load .world file (from file input, localStorage fallback, or default)
2. World.load(worldInfo) → reconstruct full world geometry
3. world.generateCorridor(start, end) → define training path
4. TrainingManager generates cars at start marking position
5. Apply brain pool from localStorage
6. Begin animation loop
```

### IWorld Interface

Both `World` and `SimpleWorld` implement `IWorld`, allowing the TrainingSimulator and Camera to work with either:

```typescript
interface IWorld {
  graph: Graph;
  markings: Marking[];
  roadBorders: Segment[];
  corridor: Corridor | null;
  buildings: Building[];
  trees: Tree[];
  zoom?: number;
  offset?: Point;
  generateCorridor(start: Point, end: Point): void;
  draw(ctx, options: WorldDrawOptions): void;
}

interface WorldDrawOptions {
  viewPoint: Point;
  cars?: Car[]; // Cars to render (draw-time input, not world state)
  bestCar?: Car | null; // Highlighted car drawn with its sensor rays
  showStartMarkings?: boolean;
  renderRadius?: number;
  screenBounds?: VisibleWorldRect; // Visible world rect for viewport culling
}
```

> **No graph hash in a draw (perf).** Every graph-derived cache (traffic
> manager, signage, draw order) is keyed by `World.graphRevision`, a number
> that changes only when the graph is reported changed. A simulator loads a
> world and never edits its graph, so no simulator computes `Graph.hash()` —
> only the world editor does, once per frame, as its change detector
> (`world.syncGraphRevision()`). The training strategy computes
> `const visible = viewport.getVisibleBounds()` once per frame and passes that
> one rectangle to `world.draw` (`screenBounds`), to the car cull
> (`carCullBounds(visible)`: the rectangle plus `WORLD_CULL_MARGIN_PX`) and to
> `drawHeatmap(visible)`. `buildSimulatorCarDrawPlan` leaves a regular car
> outside those bounds out before converting it to draw data; pool and KEYS
> cars are always in the plan (see
> [Viewport § Viewport Culling](Viewport.md#viewport-culling-getvisiblebounds)
> and [Performance](Performance.md#one-visible-rectangle-per-frame)).

### Border Modes

Three options in the **Borders** menu of `<world-setup>`:

| Mode       | Icon         | Behavior                                                           |
| ---------- | ------------ | ------------------------------------------------------------------ |
| No borders | `shield-off` | Cars ignore road borders entirely (no collision detection)         |
| Damage     | `skull`      | Cars are marked damaged on collision and stop (default)            |
| Collision  | `shield`     | Cars are pushed back onto road and continue (`borderCollision.ts`) |

### Tracking Modes

The **Follow** menu of `<world-setup>` (wired by `ToolbarModeControls` in
`modeControls.ts`):

| Mode          | Icon      | Behavior                                                                                                                                                                 |
| ------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Nothing       | `hand`    | Viewport stays in place; user pans freely                                                                                                                                |
| Best car      | `trophy`  | Viewport + camera follow a selected car from the ranked best pool (default: rank #1 / best fitness)                                                                      |
| My car (keys) | `gamepad` | Viewport + camera follow user-controlled KEYS car; the KEYS car is drawn with `showSensor: true` and the network visualizer shows its brain instead of the best AI car's |

#### Best-pool car picker

When tracking mode is **Best car**, the prev/next picker in the playback bar works
(`#bestTrackingCarPicker`):

- Label format: `CarName · rank/count` (e.g. `Car 7 · 1/5`).
- ← / → step through `session.bestPool` by rank index (`0` = current #1).
- Arrows clamp at the ends and are disabled outside **Best** mode (or when the
  pool is empty — the whole picker stays `hidden` until the pool has cars).
- Each training-frame stats refresh calls `setTrackingCarDisplay(index, pool.length, name)`
  so the label stays in sync when the pool reorders.

`TrainingSimulator.getBestTrackingCar(bestCar)` resolves
`bestPool[trackingCarIndex] ?? bestCar`. That car is the track target, the 3D
camera subject, the network-visualizer brain, and the car whose sensor rays are
drawn (via the optional `sensorCar` arg to `drawSimulatorCars`). Keys mode still
overrides: when tracking is **Keys**, the KEYS car wins for all of the above.

### Animation Loop (Pseudocode)

The loop has three clearly separated concerns: **update**, **panel refresh**, and
**draw**. `FrameLoop` schedules the frames and keeps running while the user
pause is on — pause only gates the update step. The two halves below are the
`step` and `render` callbacks the shell gives the loop.

```typescript
// One frame, as FrameLoop runs it (step, then render; a throw stops the loop).
frame(time: number): void {
  const interval = loopState.renderInterval;
  const render = framesSinceRender >= interval - 1;
  framesSinceRender = render ? 0 : framesSinceRender + 1;

  // --- UPDATE PHASE (skipped when paused, or held by a blocking modal) ---
  if (!loopState.paused) {
    // #updateSimple() or #updateWorld() depending on mode:
    //   0. world.update() — one simulation step of the traffic-light clock
    //      (world mode; never called from draw)
    //   1. Update traffic / AI cars (physics + sensors)
    //   2. Update training metrics (distance, alive/dead/frozen)
    //   3. Update viewport offset (camera tracking)
    //   4. camera.move(trackTarget)  ← tracking is an update concern
    this.#update();
  } else if (render) {
    // While paused the world is frozen but the panel must stay reactive:
    // pool table and indicator dots respond to settings changes.
    session.updateBestCarAndPool(); // + the throttled panel.renderPool()
  }

  // --- DRAW PHASE (throttled, always runs) ---
  if (render) {
    // #drawSimple(time) or #drawWorld(time) depending on mode:
    //   1. Resize canvases responsively
    //   2. viewport.reset() + world.draw()
    //   3. drawSimulatorCars() pool-ranked layers
    //   4. Visualizer.drawNetwork() (if shown)
    //   5. miniMap.draw() (if shown, world mode)
    //   6. camera.render() (if shown) ← render only, move done in update
    this.#draw(time);
  }

  // FrameLoop schedules the next frame — unless step/render threw, in which
  // case the loop stops and the page shows an error banner.
}
```

### Update/Draw Method Split

Each mode has two private methods with clear ownership:

| Method              | Mode   | Responsibility                                                                 |
| ------------------- | ------ | ------------------------------------------------------------------------------ |
| `#updateSimple()`   | Simple | Traffic + car physics, metrics, viewport offset, `camera.move()`               |
| `#drawSimple(time)` | Simple | Canvas clear, road/traffic/car draw, network vis, `camera.render()`            |
| `#updateWorld()`    | World  | Car physics via `updateWorldCars()`, metrics, viewport offset, `camera.move()` |
| `#drawWorld(time)`  | World  | Canvas clear, world/car draw, minimap, network vis, `camera.render()`          |

`camera.move(trackTarget)` belongs to the **update** phase — it advances the
camera position every frame so 3D rendering uses an up-to-date eye position.
`camera.render()` belongs to the **draw** phase and is only called on render frames.

### Pause Behavior

Pause **does not** cancel the animation loop. The `paused` flag is read inside
`animate()` to gate `#update()` only:

- Canvas keeps re-rendering the frozen state (world, cars, visualizer, camera)
- Pool table and indicator dots refresh every ~15 render frames (`TrainingSimulator.onPausedRender`)
- Settings changes (pool count, save/discard) reflect immediately without resuming
- Play/pause + render interval are owned by `<animation-loop-toolbar>`; the loop is always live

### Render Decoupling (Physics vs Draw Rate)

`animate` computes a `render` flag from a per-frame counter and the panel's
`renderInterval` (1–10, default 2). **Physics updates every frame; the draw
pass only runs when `render` is true.** This keeps the simulation stepping at
the display rate (~60 Hz) even when rendering is the bottleneck — the canvas
redraws less often (e.g. ~30 fps at interval 2). The value is user-adjustable
in the [animation-loop-toolbar panel](#control-panel-ui) and applies to both
world and simple modes. Training throughput and outcomes are unaffected — only
visual smoothness.

### Shared Spatial Grid Utilities (`ts/simulation/spatialGridUtils.ts`)

Three functions shared by all canvas-based simulators to avoid duplicating the
grid-query-and-filter pattern:

| Function                                           | Purpose                                                                                                                       |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `buildRoadBorders(world)`                          | Extracts all road-border segments (`roadBorders` + `separatorBorders` + corridor borders) from an `IWorld`                    |
| `queryBordersNearCar(grid, car)`                   | Broad-phase grid query + narrow-phase distance filter, returning only segments within the car's sensor range plus body margin |
| `pointToSegmentDistanceSq(px, py, ax, ay, bx, by)` | Sqrt-free squared-distance from point to line segment (allocation-free)                                                       |

Simple mode does **not** use the grid — its two full-length borders are passed
directly via `roadBorders`.

### Traffic-Control Grid (`ts/simulation/trafficControlUtils.ts` + `ts/math/trafficControlGrid.ts`)

A second spatial hash grid (also 150px cells) dedicated to indexing `Light`
marking polygons for AI traffic-light perception. It mirrors the border grid's
build/query pattern but is consumed only by cars with
`sensor.stateAware === true` (a per-car flag toggled in the training UI
via the "State Aware" checkbox in the init modal and live training panel;
defaults to off → legacy input layer):

| Function                                 | Purpose                                                                                                                                                                                                        |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `buildTrafficControls(world)`            | Extracts `Light` markings into `TrafficControlEntry[]` (`{ polygon, getState, directionVector }`) for a `TrafficControlGrid`                                                                                   |
| `queryTrafficControlsNearCar(grid, car)` | Broad-phase grid query + reach filter, returning `SensorTrafficControl[]` within sensor range + body margin that face the car (at most 60° off): the lights of the oncoming and the crossing road are left out |

The grid is rebuilt only when world markings change (world load / editor save),
never per frame. Light **state** is read live at query time via the `getState`
closure on each entry, so a state cycle takes effect on the next query without a
rebuild. World mode, Live Traffic Jam, and Racing each own a
`TrafficControlGrid` and forward the queried controls into
`car.update(obstacles, trafficControls)` for traffic-aware cars. Simple mode has
no lights and is unchanged.

### Spatial Congestion Heatmap (`ts/math/heatmapGrid.ts` + `ts/rendering/heatmapRenderer.ts`)

A grid-based counter that records vehicle occupancy per cell over time and
renders it as a translucent colour overlay (blue → cyan → yellow → red) on top
of the game canvas. It gives live visual analytics of traffic bottlenecks with
zero external tooling, and is shared by all three simulators.

**Data — `HeatmapGrid`:**

```typescript
class HeatmapCell {
  col: number;
  row: number;
  occupancyFrames: number; // frames where >=1 car was in this cell
  idleFrames: number; // frames where a car in the cell was near-stationary
  lostFrames: number; // speed lost there, for cars that report `lost` (Rush Hour)
}

class HeatmapGrid {
  readonly cellSize: number; // 150 (matches SpatialHashGrid)
  get totalFrames(): number; // frames since recording started
  record(cars: Car[]): void; // O(cars)/frame, O(1) cell lookup
  getHeatmapData(): HeatmapCell[]; // live cells (lazily created)
  reset(): void; // clear counters
}
```

- Cells are created lazily on first write, so memory is proportional to the
  area that has ever seen traffic, not the full map.
- A car is idle when `|speed| < 0.5 px/frame`. Damaged cars are skipped.
- `reset()` is called on simulation restart / world change / race init, and
  when the overlay is toggled off (so re-enabling starts from a clean slate).

**Rendering — `HeatmapRenderer`:**

- Draws directly onto the game context (the viewport transform is already
  applied), so world-space `fillRect` calls land in the right place.
- **Viewport-culled**: only cells intersecting the visible rect are drawn —
  ~200 cells per frame for a 2000×2000px viewport at 150px cells, cheap enough
  to run every render pass without an offscreen cache.
- Translucent (`globalAlpha = 0.35`) so cars stay visible through the overlay.
- `occupancyColor(ratio)` lerps `occupancyFrames / totalFrames` through the
  four-stop gradient and returns an `rgb(...)` string.
- `new HeatmapRenderer(grid, 'lostTime')` shows `lostFrames` instead, as one
  colour that gets stronger. Only the Rush Hour page uses it; the default is the
  occupancy above.

**Shell integration (`SimulatorShell`):**

The grid + renderer are owned by `SimulatorShell` and exposed via three
helpers, all gated on `heatmapVisible` (zero overhead when the overlay is off):

```typescript
recordHeatmap(cars: Car[]): void;                       // call from subclass update()
drawHeatmap(visible: VisibleWorldRect): void;           // call from subclass draw() with the frame's rectangle
resetHeatmap(): void;                                   // call on restart / world change
```

`heatmapVisible` is a shell field kept in sync with the `heatmap` toggle on the
`<world-layers-toolbar>` "Overlays" group via
`setHeatmapChangeListener`. Toggling off also calls `resetHeatmap()`.

**Per-simulator wiring:**

| Simulator                    | Records                               | Resets on                   |
| ---------------------------- | ------------------------------------- | --------------------------- |
| `TrainingSimulator` (simple) | cars + traffic cars                   | new training / world change |
| `TrainingSimulator` (world)  | cars                                  | new training / world change |
| `TrafficSimulator`           | placed cars (alive)                   | world reload                |
| `RaceSimulator`              | cars (only while the race is started) | race init                   |

The overlay is drawn after the world + cars but before the mini-map / network
visualizer / 3D camera, so it sits on the top-down view only.

### World Mode Update Loop (`ts/simulator/training/modes/worldModeBehavior.ts`)

The per-frame car-update phase is extracted out of `TrainingSimulator` into a free function,
mirroring `updateSimpleCars()` in `simpleModeBehavior.ts`. The simulator only computes
the inputs and reads the returned counts — it no longer owns the update logic:

```typescript
function updateWorldCars(
  cars: Car[],
  borderGrid: SpatialHashGrid,
  borderMode: BorderMode,
  collisionBorders: Segment[],
  bestCar: Car,
  idleEnabled: boolean,
  idleRange: number,
): { aliveCount: number; deadCount: number; frozenCount: number } {
  // - 'collision' mode: push damaged cars back onto road (handleCollisionWithRoadBorders)
  // - idle: freeze cars whose fitness is lower than the best car's fitness by more than idleRange (frozenCount++)
  // - 'none' mode: cars receive no borders
  // - otherwise: use queryBordersNearCar(grid, car) for broad+narrow-phase filtering
  // - traffic-aware cars additionally receive queryTrafficControlsNearCar(trafficControlGrid, car)
  //   forwarded as the second arg to car.update(obstacles, trafficControls)
}
```

The simulator owns a `TrafficControlGrid` (built from the loaded world's `Light`
markings via `buildTrafficControls(world)` and rebuilt on world change). Per
frame, cars with `sensor.stateAware === true` are passed the
`SensorTrafficControl[]` near them; non-state-aware cars receive nothing and
keep the legacy input layer. Simple mode is unchanged (no lights).

### Fitness (World Mode)

```typescript
evaluateFitness: (car) => car.fitness; // accumulated distance travelled
```

Each frame, `car.fitness += car.speed`, so fitness measures the total distance a
car has driven — the furthest traveller is "best".

### Performance: Spatial Filtering

Border and obstacle lookups are scoped per-car so each car only senses what it
can actually reach. World mode uses a two-phase scheme on top of the
[Spatial Hash Grid](Math.md#spatial-hash-grid-tsmathspatialgridts):

| Obstacle type         | Filtering strategy                                               |
| --------------------- | ---------------------------------------------------------------- |
| Traffic (simple mode) | Sort by Y, binary-search for nearby range (±400 px)              |
| Road borders (world)  | Grid query (broad phase) + exact per-car distance (narrow phase) |

The broad+narrow phase is encapsulated in `queryBordersNearCar(grid, car)` in
`spatialGridUtils.ts` and shared by world mode, traffic, and race simulators:

1. **Broad phase** — `grid.query(car.x, car.y, reach + bodyMargin + cellSize)`
   returns every segment in the surrounding grid cells. The radius scales with
   the car's actual sensor ray length (fixed the old bug where long rays missed
   borders at a fixed threshold).
2. **Narrow phase** — each candidate is kept only if its exact point-to-segment
   squared distance is within `(reach + bodyMargin)²`, using the sqrt-free
   `pointToSegmentDistanceSq`. Cell neighbours that are out of range are discarded.

This reduces each car's per-frame polygon count from the full map down to the
handful of borders it can really hit.

> Simple mode does **not** use the grid: it has only 2 (full-length) borders,
> passed directly via `roadBorders`, plus the binary-searched traffic above.

**CarPhysics** has no grid dependency at all — it receives the pre-filtered
`polygons` array and uses those for both sensor raycasting and damage detection.

---

## Live Traffic Jam Simulator (`ts/simulator/traffic/trafficSimulator.ts`)

### Purpose

An interactive sandbox where you paint trained cars onto a real world and watch
them drive themselves. Instead of a population evolving toward a goal, the user
manually drops cars one at a time and an emergent traffic jam forms as cars
weave around each other and crash.

### Access

Navigate to `/html/traffic` (or click the "Live Traffic Jam" `traffic-light` card on the landing page).

### Architecture

`TrafficSimulator extends SimulatorShell` — it reuses all the shared scaffolding
(canvases, viewport, camera, mini-map, panels, the RAF loop) and only implements
the traffic-specific `update()` / `draw()` behaviour plus click-to-spawn.

```typescript
class TrafficSimulator extends SimulatorShell {
  #world: World | null;
  #roadBorders: GridSegment[];
  #borderGrid: SpatialHashGrid; // broad-phase border lookups (via queryBordersNearCar)
  #carCellIndex: Map<string, number[]>; // car-vs-car broad phase, rebuilt once per update()
  #cars: Car[]; // single source of truth (panel is a view)
  #spawnCount: number; // names cars "1", "2", … (just the number, no "Car " prefix)

  protected update(): void; // step alive cars + follow selected car
  protected draw(time): void; // world + cars (wrecks greyed) + camera + stats
  protected isPaused(): boolean; // mirrors the stats-panel pause toggle
}
```

### Spawning a car

The active world is loaded from `StoreManager.getActiveWorld()` (falling back to
the editor world via `getEditorWorld()`). A **left-click** on the game canvas
spawns a car at the clicked world point:

```
1. Read the single selected car from the toolbar Car selector
   (toolbarPanel.getSelectedCars()[0]); alert if none selected
2. point   = viewport.getMouse(event)        ← screen → world coords
3. heading = face the nearest graph segment  ← getNearestSegment(point, …, 200)
4. car = new Car({ controlType: 'AI', x, y, angle, color: random })
         .load(selectedConfig)
   car.name = String(++spawnCount)
5. push to #cars and refresh the stats panel
```

> **Left-click is free for spawning** — viewport panning uses the **middle**
> mouse button, so painting cars never conflicts with panning the map.
>
> The spawn heading uses the same convention as the world-mode Start marking:
> `angle = carAngleFromDirection(direction)`.

### Bulk spawning

The panel's "Spawn Traffic" section lets you drop many cars at once instead of
one click at a time:

- A `numInputRowHtml`/`wireNumInputRows` count field (the shared ±-button
  numeric-input molecule, id `trafficSpawnCount`, 1–20,000) plus **1K** / **2K**
  quick buttons and a **Spawn** button that reads the count field.
- `#spawnRandomCars(count)` picks a road segment weighted by length, a random
  point along it, and the correct heading (one-way segments always face their
  direction; two-way segments pick a random side), so bulk-spawned cars start
  out already obeying traffic direction.
- `MAX_BULK_SPAWN = 20000` caps a single click; car-vs-car obstacle lookups use
  the `#carCellIndex` grid (rebuilt once per `update()`) instead of an O(n²)
  scan so large populations stay responsive.

### Car picker (unified Car selector)

The traffic page uses the World Setup toolbar's **unified Car selector** in
**single-select** mode — the same selector used by Race (multi) and Training
(single). It is configured during init via:

```typescript
this.toolbarPanel.configureSelectors({
  carMode: 'single',
  onWorldSelected: (entry) => this.#loadWorld((entry?.data as World) ?? null),
});
```

The selector lists **every car across sources** (loaded → store) from
`StoreManager.getAllCars()`. Spawning reads the active car via
`toolbarPanel.getSelectedCars()[0]` (which returns `StoreManager.getActiveCars()`);
if nothing is selected the user is prompted to pick a car first. The old
`showSpawnCarPicker` / `setSpawnCars` / `getSelectedSpawnCar` /
`setSpawnCarChangeListener` API has been removed.

### Collision & ghosting

Car physics treats every nearby obstacle polygon the same — road borders and
other cars alike. The traffic simulator builds each alive car's obstacle set per
frame via `queryBordersNearCar(this.#borderGrid, car)` (shared utility) and
feeds it to `car.update(obstacles, trafficControls)`:

| Obstacle source | Filtering                                                                          |
| --------------- | ---------------------------------------------------------------------------------- |
| Road borders    | `SpatialHashGrid` broad phase + exact narrow-phase distance (sqrt-free)            |
| Other cars      | `#carCellIndex` grid broad phase (rebuilt once per `update()`) over **alive** cars |
| Traffic lights  | `TrafficControlGrid` broad phase + reach filter (only for traffic-aware cars)      |

The simulator owns a `TrafficControlGrid` rebuilt on world load (via
`buildTrafficControls(world)`). Per frame, state-aware cars receive
`queryTrafficControlsNearCar(grid, car)` as the second `car.update()` argument;
non-state-aware cars are passed nothing and drive with the legacy input layer.

Both follow the toolbar **border mode**: when it is `none` there is no collision
at all (free driving). When a car crashes it becomes **ghosted**:

- It stays on the road, frozen, rendered grey (`showMask: false`).
- It is excluded from every other car's obstacle set, so traffic flows around
  the wreck without chain-reaction damage.

### Statistics panel (`<traffic-panel>`)

The docked side panel (`ts/ui/organisms/trafficPanel.ts`) is a pure view over
the simulator's `#cars` array.

- **Statistics:** the number of cars (`#trafficCount`), and the speed and the
  distance of the selected car ("—" without one).
- **Spawn tab:** the count field, "Add 1,000" and "Add 2,000" (they spawn at
  once), and two switches: "Turn new cars around" and "All lights green".
- **Cars tab:** the search, Unselect and the list below.
- **Brain tab:** the network canvas of the page (`data-slot="brain"`).
- **Actions:** "Spawn N cars" (N is the count field), "Clear all" and "Delete
  crashed". With the controls hidden, the playback bar has "Add cars", which
  does the same as "Spawn N cars" (`panel.spawnChosenCount()`).

The `KeyboardManager` owns the state of the two switches, because R and G change
it too: a click calls `setToggleActive('keyR' | 'keyG', on)`, and the bindings'
`onActivate` / `onDeactivate` show the result with `panel.setReverse(on)` /
`setGreenLights(on)`. The switches are buttons, not checkboxes: a focused
`<input>` would keep the shortcuts from working.

| In a row of the list | Content                                             |
| -------------------- | --------------------------------------------------- |
| Colour swatch        | Car colour (grey when crashed)                      |
| Name                 | Sequential number only (`car.name`, e.g. `1`, `2`)  |
| Status               | alive / crashed                                     |
| Speed                | Live `car.speed`                                    |
| Distance             | Accumulated travel (`car.fitness`) in metres        |
| Config (caret)       | Expandable, read-only view of the car's full config |
| Remove (✕)           | Drops a single car                                  |

`setCars(cars)` rebuilds the list when membership changes (spawn / remove /
clear); `refresh()` updates the live values in place every render frame without
destroying expand state.

> **Perf (large fleets):** the draw loop calls `refresh()` at 60 Hz, but on a
> 1000-car fleet writing `textContent` / `style` / `classList` on every row each
> frame dominated the frame with **Recalculate Style + Layout + Pre-paint** (the
> flex `order` re-sort forced a full re-layout). `refresh()` is now **throttled**
> to `TRAFFIC_REFRESH_INTERVAL_MS` (200 ms ≈ 5 Hz), and every DOM write is
> **change-guarded** against a cached previous value (`lastSpeedKmh`/`lastDist`/
> `lastSwatch`/`lastCrashed`/`lastSelected`/`lastOrder`) so unchanged rows touch
> no nodes and `style.order` is only rewritten when the sort order actually
> changes. Structural changes (select / `setCars` / `unselect`) call
> `refresh(true)` to bypass the throttle and update immediately.
>
> The **speed** readout additionally uses a deadband
> (`SPEED_UPDATE_THRESHOLD_KMH` = 2 km/h): it is repainted only when the value
> moves by at least the threshold (or the car reaches a full stop → 0), so small
> engine jitter of a km/h or two stays readable instead of flickering.

A search input above the car list (`#trafficCarSearch`) filters the visible
rows by name as you type — client-side only (`#applyFilter()` toggles each
row's `display`), so it never touches `#cars`/removal/selection.

### View controls

There is no dedicated "View" panel section — both the main viewport and the
mini-map zoom via mouse **scroll wheel**:

- Main viewport: the usual `Viewport` wheel handler (see [Viewport.md](Viewport.md)).
- Mini-map: scroll-to-zoom is wired by the shared `wireMiniMapWheelZoom(canvas,
() => this.miniMap)` helper (`ts/mini-map/miniMap.ts`), called once in the
  constructor of **every** simulator (training, human-backprop, traffic, race)
  and the world editor. It calls `miniMap.zoomIn()`/`zoomOut()` on `e.deltaY`'s
  sign and only ever changes the mini-map's own scale.

Zoom sync is **one-way**: each `miniMap.draw()` call passes
`mainViewportZoom: this.viewport.zoom`, so zooming the main viewport scales the
mini-map proportionally, while zooming the mini-map never affects the main
viewport. The mini-map's `ScaleIndicator` overlay is drawn by default on every
simulator. See [Viewport.md](Viewport.md#one-way-zoom-sync) for details.

### Interactions

| Listener     | Effect                                                           |
| ------------ | ---------------------------------------------------------------- |
| Select (row) | Track that car — viewport offset + `camera.move()` follow it     |
| Remove (✕)   | Splice the car out of `#cars` and rebuild the list               |
| Unselect     | Clear the tracked car without removing it                        |
| Clear        | Empty `#cars` and rebuild the list                               |
| Pause        | Freeze `update()` (canvas keeps redrawing)                       |
| Search       | Filter the visible rows by name (client-side, no `#cars` change) |

### Differences from the training simulator

| Aspect         | Training `TrainingSimulator`      | `TrafficSimulator`                                       |
| -------------- | --------------------------------- | -------------------------------------------------------- |
| Population     | Generated by the training manager | Hand-placed by the user (click to spawn)                 |
| Goal           | Evolve toward best fitness        | None — emergent traffic                                  |
| Car-vs-car     | No (cars ignore each other)       | Yes (with wreck ghosting)                                |
| Side panel     | `<training-panel>`                | `<traffic-panel>`                                        |
| Tracking       | Toolbar tracking mode (best/keys) | Stats-panel selection                                    |
| Toolbar extras | —                                 | Spawn Car picker; tracking group and camera debug hidden |

**The same on every width:** `#initToolbar()` hides the pool-tracking group
(the panel's selection decides what is followed; "Unselect" in the Cars tab
stops it) and registers all bindings. What a phone has no use for, such as the
Keys menu, is hidden by `styles/pages/_mobile.css`, so a rotation needs no
reload. See [Phone](#phone).

---

## Human Backpropagation Simulator (`ts/simulator/humanTraining/humanBackpropSimulator.ts`)

### Purpose

A standalone single-car simulator where a human teaches a neural network to
drive by example. The car's brain learns to imitate the human's keypresses each
frame via backpropagation (`ImitationTrainer`). No AI population,
gene pool, generations, or training panel — just one car, one brain, one
teacher.

### Access

Navigate to `/html/human-training` (Full World) or
`/html/human-training?mode=simple` (Simple Road), or click the "Human
Backpropagation" `graduation` card on the landing page.

### World Setup Toolbar

The shared `<world-setup>` toolbar is trimmed for this single-car simulator:

- **Simple mode** shows only the Settings groups for scrolling and performance.
- **World mode** hides the Car picker, the selected-car row, and Tracking; the
  World and Viewport sections remain available.

### Architecture

`HumanBackpropSimulator extends SimulatorShell` — reuses the shared scaffolding
(canvases, viewport, camera, mini-map, toolbars, RAF loop, network visualizer)
and implements the single-car update/draw behaviour. It supports both simple
road and full world modes (selected via `?mode=simple` URL param), reusing the
same `SimpleWorld` / `World` setup and traffic generation as the training
simulator.

```typescript
class HumanBackpropSimulator extends SimulatorShell {
  #mode: 'simple' | 'world';
  #panel: HumanTrainingPanelElement;
  #configModal: HumanTrainingConfigModalElement;
  #car: Car | null; // single KEYS car
  world: IWorld | null;
  roadBorders: Point[][] | null;

  protected update(): void; // step car + traffic, track viewport, accuracy, auto-save
  protected draw(time): void; // world + car + visualizer (with match rings) + camera
}
```

### Car lifecycle

1. On entry, the config modal (`<human-training-config-modal>`) collects car
   parameters, pre-filled from the saved brain's `CarInfo` when one exists in
   `humanTrainedCar` (the fields are editable, not locked). Its car-config
   controls match the training-init modal's layout and input styles.
2. `#applyConfigAndCreateCar` creates a single KEYS car with the chosen config,
   reusing the saved brain when every layer has the same size (else a fresh random
   brain — status shows "config changed, brain reset"). The chosen config is
   mirrored into the panel's inline Car Config section.
3. `Car.setLearningFromHuman(true)` enables training. Training runs only on
   frames that actually change the situation.
4. On crash, `#onCrash` saves the brain, forgets the last moments and puts the
   car back three seconds (world) or at the start (simple road).
5. An edit in the panel's **Car** tab waits: the tab says "Your changes are not
   running yet." until **Rebuild the car** (`#applyInlineConfig`) or **Undo**.
   Rebuilding starts at the start position with the autopilot off, preserving the brain when the network topology (rays / state-aware / hidden
   layers) is unchanged and starting a fresh one otherwise. **Restart drive**
   respawns the car without touching the brain; **New brain** reopens the config
   modal and starts a fresh random brain (like the training simulator's "New
   Training").

### Accuracy display

Each frame, `#updateAccuracy` hands the brain's `lastBrainOutput` and the
human's actual keypresses to an `AccuracyTracker`
(`ts/simulator/humanTraining/accuracyTracker.ts`), which compares them across
all 4 channels (forward/left/right/reverse), owns the rolling window, and
returns the panel update (or `null` when nothing should change). The simulator
only forwards that update to the panel and reads `currentMatch` for the
visualizer rings; it calls `resetWindow()` on a new brain, an autopilot change,
a crash, and **Restart drive**. The tracker has no DOM/canvas dependency and is
unit-tested directly (`tests/unit/simulator/humanTraining/accuracyTracker.test.ts`).
Match/mismatch is shown two ways:

- **Network visualizer** — green/red rings on output neurons (via the `match`
  parameter to `NetworkVisualizer.draw`).
- **Panel** — a rolling-window accuracy percentage (last 120 frames ≈ 2 seconds)
  - per-key match dots + per-channel accuracy % under each key indicator.

The rolling window ensures the accuracy reflects **recent** driving conditions
rather than all-time cumulative — when the user switches from forward-only to
dodging traffic (pressing left/right), the percentage drops quickly to reveal
the mismatches instead of being diluted by hundreds of forward-only frames.
Per-channel accuracy (↑/←/→/↓ each with their own %) makes it clear which
controls the brain has learned and which it still struggles with.

Accuracy compares the brain's prediction against the human's **raw** key holds
(`Controls.humanControls`), not the effective controls the brain drives, so it
stays meaningful both when driving manually and when correcting the brain during
autopilot (DAgger). On idle frames (no keys held) the display freezes; it clears
to `—` only when the car is damaged.

### The lesson

Three steps — show, it drives, correct — with one button to hand the wheel over.
How the brain learns, the reaction time, the crash rewind and the measured limits
are in [NeuralNetwork.md § Human Backpropagation Mode](NeuralNetwork.md#human-backpropagation-mode).

### Panel info

The docked `<human-training-panel>` shows:

- **Statistics** — speed in km/h, training frames (frames where the brain
  actually trained, `brainChangedThisFrame`: a novel/decision frame that changed
  weights, including DAgger corrections in autopilot) and accuracy (rolling
  window %).
- **Learn tab** — the three steps with the current one marked, how much was shown,
  **Let it drive now** / **Show it more**, the seconds the car drove on its own, one
  line of advice, the LEARNING (green) / PAUSED (orange) badge, the mode (the simple
  road says "beta") and a **brain activity** dot. **More controls** (closed) holds the
  switches **Learning** and **Autopilot**, the **learning rate** slider (0.01–0.5) and
  the accuracy per key.
- **Brain tab** — the network canvas, and "Weights and biases" (the
  brain inspector), closed at first.
- **Car tab** — the car form (the shared `CarConfigPanel`, same as the training
  panel; both it and the two start dialogs read and write through the one
  `CarConfigForm` in `ts/ui/molecules/carConfigForm.ts`). An edit waits for
  **Rebuild the car** (see Car lifecycle step 5).
- **Autopilot banner** — "The car drives", above the actions, in every tab.
- **Actions** — **Restart drive** (respawn, keep brain), **New brain** (reopen
  the config modal for a fresh brain), **Save**, **Clear** and **.car**
  (download).
- **Storage** — a dot with a text, "Saved" (green) or "Not saved yet" (orange);
  the Learn tab repeats the dot. It turns orange the moment training changes a
  weight and green on the next auto-save. Beside it the status: "Brain: fresh",
  "Brain: loaded from save" or "Brain: saved".

### Persistence

| Key               | Content                                                                                       |
| ----------------- | --------------------------------------------------------------------------------------------- |
| `humanTrainedCar` | Single `CarInfo` (brain + config), auto-saved every ~60 frames + on crash + on `beforeunload` |

Saving is owned by `BrainAutoSave`
(`ts/simulator/humanTraining/brainAutoSave.ts`): `tick()` runs once per
simulator update and writes on every 60th, `saveNow()` writes immediately
(manual **Save**, crash, `beforeunload`) without restarting that cadence. It
receives `{ getCarInfo, storage, onSaved, onSaveFailed? }`, so the storage is
injectable and the class is unit-tested without `localStorage`. A refused write
(quota exceeded, storage blocked) is caught: `saveNow()` returns `false` and
calls `onSaveFailed`, which the simulator shows as an orange dot plus a
"NOT saved" status — it never throws into the frame loop. The key is exported as
`HUMAN_TRAINED_CAR_KEY`.

Auto-save is kept but made visible: the panel's Storage status dot shows saved
(green) vs unsaved (orange), and **Save** persists immediately while **Clear**
deletes the saved brain (the live brain keeps driving).

### Differences from the training simulator

| Aspect                | Training `TrainingSimulator` | `HumanBackpropSimulator`           |
| --------------------- | ---------------------------- | ---------------------------------- |
| Population            | N AI cars + 1 KEYS car       | 1 KEYS car only                    |
| Learning method       | Neuroevolution (GA)          | Backprop on the shown drive        |
| Side panel            | `<training-panel>`           | `<human-training-panel>`           |
| Config UI             | `<training-init-modal>`      | `<human-training-config-modal>`    |
| Gene pool/generations | Yes                          | No                                 |
| Brain persistence     | `bestPool` (top-K CarInfo[]) | `humanTrainedCar` (single CarInfo) |
| Autopilot toggle      | No                           | Yes (P key; DAgger corrections)    |
| Learning toggle (L)   | N/A                          | Yes (pause/resume training)        |
| Accuracy display      | No                           | Match rings + rolling-window %     |

---

## Layout Management (`ts/simulator/rendering/layoutManager.ts`)

`computeSimulatorLayout(input)` is the arithmetic: window size and
what is shown go in, one rectangle or `null` (not shown) per canvas comes out.
`resizeSimulatorLayout(canvases, state, viewport)` measures the page, applies
the result and returns it. It runs in every drawn frame, so it compares all its
inputs with the last call first and writes nothing when they are the same:
setting `canvas.width` clears the canvas.

A page has one of two arrangements (`SimulatorShell.arrangement`), or `null` when
it sizes its canvases itself (the race with a phone or a webcam):

| Arrangement | Pages                                     |
| ----------- | ----------------------------------------- |
| `docked`    | Training, live traffic and human training |
| `race`      | Race, in its default mode                 |

In a window of 899 px or less `docked` and `race` become the [phone](#phone)
layout.

### Docked

One large view, a 320 px side panel (`P`; 0 while hidden) and a second, small
view. For a window `W × H`, with `M = W − P`:

| Layout                | Map (`gameCanvas`)                 | 3D (`cameraCanvas`)            |
| --------------------- | ---------------------------------- | ------------------------------ |
| Map large             | 0, 0, M, H                         | M, 0, P, 180; none when P is 0 |
| 3D large, world       | M, 0, P, 180; none when P is 0     | 0, 0, M, H                     |
| 3D large, simple road | M − 216, 16, 200, H − 32 (a strip) | 0, 0, M, H                     |
| 3D view switched off  | 0, 0, M, H                         | none                           |

- The mini-map floats at 16, H − 196 and is 180 × 180. It is always black with
  white roads (`SimulatorShell.miniMapGreenPalette`), and the map's scale label
  moves beside it (`scaleLeft`).
- The network canvas is a child of the page's panel (`data-slot="brain"`) and
  gets the size of its tab. It is drawn only while the Brain tab is open:
  `SimulatorShell.useDockedPanel(panel)` connects the tabs to
  `layoutToolbar.setVisualizerShown(on)`, and `#swapViewsBtn` to the layout.
- A map with no place is hidden at its last size, because a `Viewport` cannot
  work with a canvas of size 0, and is not drawn (`SimulatorShell.mapShown`).
- The result is on `#simulatorLayout` for the stylesheet: `.docked`,
  `.panel-hidden`, `.has-mini-map`, `data-small-view` (`panel`, `strip`,
  `none`) and `data-large` (`map`, `camera`).
- `#swapViewsBtn` on the small view and the View menu call the same
  `layoutToolbar.setLayoutMode(mode)`.
- **Hide controls** (`LayoutPanelState.controlsHidden`, from
  `<world-setup>`) makes P 0 like a hidden panel. `<training-panel>` is then a
  card over the map that takes no room; the other
  two panels are hidden.

### Race

No panel. The large view is the whole window, the small one an inset of 320 × 200
at the top right, 16 px from the edges. The mini-map is 250 × 250, 20 px from the
bottom and right edges. `data-small-view="inset"` and `data-large` go on `<body>`,
because this page has no `#simulatorLayout`.

### Phone

Up to `PHONE_MAX_WIDTH` = 899 px (`ts/ui/atoms/breakpoint.ts`; the media query of
`styles/pages/_mobile.css` repeats the number, and
`tests/unit/panels/breakpoint.test.ts` compares them).

At the bottom of the page is one block: `<phone-nav>`. Its box is as high as all
of its rows (statistics, playback bar or the editor's hint, buttons, safe area);
the rows that belong to other elements are laid over it by the stylesheet. Its
measured height goes into the layout as `phoneBottom`, so CSS alone decides which
rows there are. With `H' = H − phoneBottom`:

| Piece                 | Place                                        |
| --------------------- | -------------------------------------------- |
| Large view            | 0, 0, W, H'                                  |
| Small view            | W − 150, 62, 140, 88                         |
| Simple road, map      | W − 102, 62, 92, at most 210                 |
| Mini-map, if switched | left bottom corner (race: right), 10 px away |

- **Sheets.** `PhoneSheets` (`ts/ui/organisms/phoneSheets.ts`) opens the side
  panel, the tool rail and its menus over the block, one at a time. They are the
  same elements as on a computer with the class `.sheet-open`; a wide window
  ignores it. A simulator calls `usePhoneNav(entries, panel)`: an entry opens a
  `tab` of the panel or a `menu`, or it `run`s at once (the green one). "Tools" is
  added to every page.
- The network is drawn only while the Brain sheet is open.
- `applyMobileDefaults()` starts a phone without network and mini-map. The
  mini-map switch is kept for each of the two layouts, so a rotation restores it.
- **Hide controls** leaves the large view, the playback bar and the pool card.
- `?mode=phone` removes the element: phone tilt has a layout of its own.

---

## Simulator Car Rendering (`ts/simulator/training/simulatorCarDrawPlan.ts` + `rendering/simulatorCars.ts`)

Car drawing is split along the domain/rendering boundary:

- **`simulatorCarDrawPlan.ts` (domain adapter)** — `buildSimulatorCarDrawPlan(...)`
  knows about `Car`, car types and pool membership. It classifies the cars into
  the four layers below, converts each distinct `Car` to plain `CarDrawData`
  exactly once (`car.toDrawData()`), decides which car shows its sensor, and
  returns a `SimulatorCarDrawPlan` (`regular` / `previousPool` / `currentPool` /
  `keys` + viewport bounds, `drawMasks`, pool colours). It also exports the
  `drawSimulatorCars(ctx, ...)` convenience wrapper (build plan → render) that
  the mode behaviors call — the signature below.
- **`rendering/simulatorCars.ts` (pure renderer)** — `drawSimulatorCars(ctx, plan)`
  walks the plan and calls `CarRenderer.draw(ctx, data, options)`. It never sees
  a `Car`; it applies the layer order, the viewport cull, the batch alpha and
  the pool colours from the plan. Pool lists are best-first and are drawn
  back-to-front so the top rank paints last.

### `drawSimulatorCars(ctx, cars, bestPool, viewportTop, viewportBottom, drawMasks, poolColor, prevPoolCars, prevPoolColor, viewportLeft, viewportRight, keysShowSensor, sensorCar?)`

Draws cars in layered order for visual clarity. Each car's plain draw data is drawn with `CarDrawOptions` — no external state mutation:

```typescript
interface CarDrawOptions {
  showSensor?: boolean; // Draw sensor rays (default: false)
  showMask?: boolean; // Use sprite image vs colored polygon (default: true)
  colorOverride?: string; // Override car color without mutating car.color
  alpha?: number; // Opacity (only set when differing from the batch default)
  showName?: boolean; // Draw rank label (#1, #2, etc.)
}
```

Optional trailing `sensorCar` selects which pool car draws sensor rays. When
omitted, rank #1 (`bestPool[0]`) keeps the legacy default. Training modes pass
the tracked car from `getBestTrackingCar` (or the KEYS car when tracking keys).

```
Layer 1: Regular AI cars
  - globalAlpha set to 0.2 ONCE for the whole batch (not per car)
  - drawCar(ctx, data, { showMask: drawMasks })
  - Skip pool cars and KEYS car
  - Viewport culled on BOTH axes (only draw if x AND y within visible bounds)

Layer 2: Previous pool cars (from last generation)
  - drawCar(ctx, data, { colorOverride: prevPoolColor, showMask: true, showName: true })
    (`prevPoolColor` defaults to 'deepskyblue')
  - Skip cars that are also in current pool

Layer 3: Current pool cars
  - drawCar(ctx, data, { colorOverride: 'gold', showMask: true, showName: true, showSensor })
  - Sensor rays on `sensorCar` when provided, else only rank #1
  - Drawn lowest-rank first so best is on top

Layer 4: KEYS car (if present)
  - drawCar(ctx, data, { showMask: drawMasks, showSensor: keysShowSensor })
  - Always visible; sensor rays render only when the toolbar tracking mode is
    "keys" (so the user can debug driving with the sensor visible)
```

### Rendering performance: cached mask sprites

`drawMasks` is enabled while `carCount <= 5000`. The mask is no longer rebuilt
per frame: `Car` keeps one shared sprite image plus a static cache of
pre-composited, color-tinted sprites keyed by `${color}|${width}|${height}`. The
expensive fill + `destination-atop` + `multiply` compositing happens **once** per
unique key; thereafter every car of that color/size draws with a single
`drawImage`. This is what keeps masked rendering cheap at large populations (the
threshold was raised from 500 to 5000 after this change). Damaged cars (or cars
drawn before the sprite image has loaded) fall back to the plain car image.

---

## Pool Manager (`ts/simulation/genetics/poolManager.ts`)

Pure functions for car population management:

### `createCarsForTraining(count, type, config, startInfo, rng?): Car[]`

Creates N identical cars at the start position with given physics/sensor config. All cars start with randomly initialized brains.

### `brainsCompatible(a, b): boolean`

Checks that two networks have identical topology (same number of levels; same
input and output size at each level). Used as a guard in `applyPoolToCars` before
any brain assignment.

### `applyPoolToCars(cars, pool, mutationRate, rng?): void`

Applies saved brains to the car population. Before each assignment, topology
compatibility is checked — if the stored brain does not match the freshly-created
car's architecture (e.g. user changed hidden layers), the assignment is silently
skipped and the car keeps its randomly-initialized correct-topology brain:

- First K cars (K = pool.length): exact copy of stored brain, **if compatible**
- Remaining cars: `NeuralNetwork.mutateFromPool(brains, mutationRate)`, **if compatible**

This fixes the bug where changing hidden layers had no visible effect — new cars
were built with the correct topology but then immediately overwritten with
incompatible stored brains.

### `getSortedAICars(cars, evaluateFitness): Car[]`

Returns AI cars sorted by fitness (best first). Excludes KEYS cars. Used by the
infrequent paths (save, next-generation) that need a full ordering.

### `getTopAICars(cars, evaluateFitness, k): Car[]`

Returns just the top `k` AI cars by fitness, highest first, in a single
partial-selection pass — **no full sort and no filtered-array allocation**.
Equivalent to `getSortedAICars(...).slice(0, k)` but far cheaper for the
**per-frame** `updateBestCarAndPool` call, where `k` (pool size, ≤20) is tiny
relative to the population (thousands). Verified equivalent to the full-sort
reference over randomized trials.

### `getTopCarInfoPool(cars, evaluateFitness, poolSize): CarInfo[]`

Returns the top K car configurations as `CarInfo[]` for storage/next generation.

---

## Storage Manager (`ts/simulation/genetics/storageManager.ts`)

### `loadPoolFromStorage(fallbackConfig?): CarInfo[]`

```
1. Try unified key: localStorage.getItem('bestPool')
2. If found: parse and return

3. Legacy migration (auto-triggered on first load):
   - Read 'bestBrains' or 'bestBrain' (old format: just networks)
   - Read 'bestCarInfo' (old format: physics only)
   - Combine into unified CarInfo[] pool
   - Write to 'bestPool', delete legacy keys
   - Log migration message

4. If nothing found: return []
```

### `savePoolToStorage(pool: CarInfo[]): boolean`

Writes `JSON.stringify(pool)` to `localStorage['bestPool']`. Returns `true`
when written, `false` when the pool is empty or the browser refuses the write
(quota exceeded / storage blocked) — it never throws. The training panel's
**Save** alerts the user on a refused write.

### `discardStoredPool(): void`

Removes `bestPool` and all legacy keys from localStorage.

### `loadRaceCars(): CarInfo[]` / `saveRaceCars(pool: CarInfo[]): void`

Race-only car list persistence under the `raceCars` key. Used by the race "Load
car(s)" button so race-loaded cars never overwrite the training pool. The
simulator/training mode remains the sole owner of `bestPool`.

### Store seeding (multi-select)

On startup the training panel seeds the pool from the store's active cars when
no `bestPool` exists. With multi-select store cars, the panel uses
`StoreManager.getActiveCars()`:

- If all selected cars share identical params (`CarLoader.allParamsMatch`), the
  whole selection seeds the pool (`savePoolToStorage(activeCars)`).
- Otherwise it alerts and seeds only the first selected car.

---

## Preview Simulator (landing page)

### Purpose

A self-contained, **non-interactive** "live traffic" showcase rendered on a
single canvas as the landing page's second screen. It gives visitors a live
glimpse of the trained cars driving a real map before they pick a mode. It is
not a training tool — there is no gene pool, no panel, no toolbars, no network
visualizer, and no mini-map.

### Access

`index.html` only. It has no URL of its own — scroll down past the mode-card
grid and the wide **Live Preview** card slides up as a fixed overlay (see the
landing scroll sequence below).

### Architecture

`PreviewSimulatorElement` (`ts/ui/molecules/previewSimulator.ts`, the
`<preview-simulator>` custom element) reuses the real `World` / `Car` /
`Viewport` stack — the same driving brains and physics as the Live Traffic Jam
simulator — through `PreviewSimulatorEngine` (`ts/landing/previewSimulatorEngine.ts`),
a small purpose-built engine over `FrameLoop`, instead of extending
`SimulatorShell`. The element is a molecule and does not import the engine:
it exports the `PreviewEngine` port (`activate` / `deactivate` / `resize`) and
`ts/landing/entry.ts` injects a factory with `setEngineFactory(...)`. Without
a factory `activate()` resolves and nothing runs. This keeps the landing page light: no scaffolding, no panels,
and the loop is inert until scrolled into view.

```typescript
class PreviewSimulatorElement extends HTMLElement {
  activate(): Promise<void>; // lazy-init the world, then start the RAF loop
  deactivate(): void; // stop the loop (last frame stays painted)
}
```

### Lifecycle

- **Inert by default.** `connectedCallback()` only creates the canvas + a
  `ResizeObserver`; no world is built. The showcase costs nothing while the
  mode-card grid is on screen.
- **Lazy init on first `activate()`.** `#init()` runs `StoreManager.init()`,
  picks a world and car configs from the store (below), builds the `World`, a
  standalone `Viewport`, the border/traffic spatial grids, spawns the cars, and
  centres the camera on the swarm.
- **`deactivate()`** cancels the RAF loop and leaves the last frame painted.
- `disconnectedCallback()` deactivates and disconnects the observer.

The landing scroll controller (`initLandingPreview`, below) calls `activate()`
when the card is at least ~2 % on screen and `deactivate()` when it leaves.

### World & car selection (from the store)

- **World:** the first `PREFERRED_WORLDS` match (`Ashkelon_part.world` — a
  compact map — then `Ashkelon_city.world`); otherwise the active store world if
  it has roads; otherwise the first store world with any road segments. The
  curated maps win over the active selection so the showcase always frames a
  road-dense neighbourhood. If none has roads the canvas stays blank and
  `activate()` is a no-op.
- **Cars:** all store cars (bundled + user-loaded), falling back to the active
  car set. Each spawned car loads a random config from this list.

### Simulation loop

At init a random **anchor** segment is chosen and the road network is filtered
to the segments within `CLUSTER_RADIUS` (2000 world px) of it
(`#buildCluster()`, falling back to the whole network if fewer than
`MIN_CLUSTER_SEGMENTS` are nearby). `PREVIEW_CAR_COUNT` (20) cars spawn — **and
respawn** — only on those cluster segments, facing the segment's travel
direction (two-way segments may flip at random). Clustering keeps the swarm
together so the camera never drifts to an empty part of a large map. Each frame
`#update()`:

1. **Respawns wrecks** — a `damaged` car is replaced by a fresh one elsewhere in
   the cluster so the scene never empties out.
2. **Feeds sensors** — road borders (`queryBordersNearCar` over a
   `SpatialHashGrid`), the other cars' polygons (an O(n²) neighbour scan,
   trivial at 20 cars), and — for state-aware brains only — nearby traffic
   controls (`queryTrafficControlsNearCar` over a `TrafficControlGrid`). Cars
   crash into road borders as well as each other
   (`PREVIEW_BORDER_COLLISION = true`).
3. **Eases the camera** toward the centroid of the alive swarm
   (`CAMERA_EASE = 0.06` per frame) so the view drifts with the pack.

`#draw()` resets the viewport and draws the world (with `showStartMarkings:
false` and viewport culling) then the alive cars with their collision masks. The
render radius is **sized to the card** (`#fullViewRenderRadius()` = the visible
bounds' half-diagonal + `RENDER_RADIUS_MARGIN`) rather than the viewport's
default, so pseudo-3D buildings and trees fill the whole preview instead of a
central disc. When the page is loaded with `?paused` (the visual-test hook)
`activate()` paints exactly one deterministic frame and skips the loop.

### Landing scroll sequence (`ts/landing/landingPreview.ts`)

`initLandingPreview()` wires a **symmetric reveal + auto-slide**
scroll-transition between the mode-card grid (page 1) and the Live Preview card
(page 2). It is a DOM/CSS controller only — it does not touch the simulator
beyond `activate()` / `deactivate()`.

The scroll runway is a hidden `.preview-track` spacer (`125vh`); scroll consumed
inside it maps directly to gate/slide zones. The grid remains in normal document
flow, and the header keeps a stable layout footprint throughout:

| Zone        | Scroll span | Behaviour                                 |
| ----------- | ----------- | ----------------------------------------- |
| Bottom gate | `[0, r]`    | Page 1, "Watch them drive" pill rises     |
| Slide zone  | `[r, H−r]`  | Card slides up; auto-snapped, never rests |
| Top gate    | `[H−r, H]`  | Page 2, "Back to main" pill drops in      |

where `r = REVEAL_FRAC · vh` and `REVEAL_FRAC = 0.2`. Key behaviours:

- **Never rests half-way.** Inside the slide zone the controller `snapTo()`s
  whichever page you're heading toward, using a custom `glideTo()` RAF animation
  (`SLIDE_MS` / longer `DOWN_SLIDE_MS` for the page-1 → page-2 glide) instead of
  native smooth scroll for explicit, gentle timing.
- **Dwell.** A fully-revealed pill lingers `DWELL_MS` before the page
  auto-slides in the pill's lead direction.
- **Stable header geometry.** The header does not resize, collapse, or change
  sticky offsets during scrolling. It fades out while page 1 is moving under
  the preview and returns when page 2 has fully arrived; `--header-h` is only
  published for the fixed preview position.
- **Monotonic card motion.** The card transform follows the clamped slide
  fraction directly in both directions, so reverse scrolling cannot produce a
  bump or brief visual reversal.
- **Sim gating.** The sim runs only while the card is `> 2 %` on screen; page 1
  is hidden (`body.preview-page2`) once page 2 fully covers the viewport so the
  body's fixed glow backdrop shows through the transparent scene.
- **Endpoint tolerance.** The pill is hidden within `PAGE_EDGE_EPSILON_PX` of
  either page endpoint to absorb fractional layout rounding at the maximum
  scroll position.

### Manual interruption

Manual wheel, touch/pen, or scroll-key input cancels the active glide and dwell.
The card follows the actual scroll position while input continues. After
`MANUAL_IDLE_MS` (140 ms) without another scroll event, the controller resumes
the normal gate/slide decision from that real release position. The glide and
scroll-state updates share one RAF scheduler, so programmatic `window.scrollTo()`
calls cannot fight a newer manual position.

---

## Reference notes

Detailed notes that used to live in `AGENTS.md`. `AGENTS.md` keeps the rule each one supports as one line; the reasoning, the names and the history are here.

### Simulator car drawing = plan builder + pure renderer

`ts/simulator/training/simulatorCarDrawPlan.ts` holds the domain decisions (`buildSimulatorCarDrawPlan(...)`: classifies cars into regular / previous-pool / current-pool / KEYS layers, converts each `Car` to `CarDrawData` once, and picks which car shows its sensor) and exports the `drawSimulatorCars(ctx, ...)` wrapper the mode behaviors call. `ts/simulator/training/rendering/simulatorCars.ts` is the pure renderer: it only walks a `SimulatorCarDrawPlan` (layer order, the plan's viewport-bounds cull, batch alpha, pool colours) and calls `CarRenderer.draw` — it must not import `Car` or know about pool membership.

### `ts/simulation/` vs `ts/simulator/`

`ts/simulation/` is layer 4 — DOM-free services (`genetics/trainingSession.ts`, `genetics/poolManager.ts`, `genetics/storageManager.ts`, `spatialGridUtils.ts`, `trafficControlUtils.ts`, `types.ts`). `ts/simulator/` is page code (layer 6): shells, mode behaviours, page hosts. New DOM-free logic shared by simulators goes in `ts/simulation/`.

### Traffic flow (`ts/simulation/flow/`)

The model behind the Rush Hour page (`html/rush-hour.html`): thousands of simple cars drive from the houses to the city exits. The finished plan is `tasks/archive/20261226-city-traffic-flow/city-traffic-flow.md`.

`compileRoadNetwork(graph)` (`ts/world/traffic/roadNetwork.ts`) turns the drawn segments into `RoadLink`s: one per travel direction between two nodes. A node is a junction, a dead end, or a place where the road type, lanes, speed or roundabout flag changes; a bend is not a node. The network is a snapshot of the graph.

- **Lanes.** Traffic keeps right: a direction owns the rightmost lanes of the road, and `laneOffset(link, lane)` is measured from the centreline of the whole road towards `rightOf(direction)`. The painted lanes of the editor (`laneGuidesForSegment`) run the same way. The file holds only the total, so an odd lane goes to the drawn direction, and a single lane serves both.
- **Speed.** The posted limit, else a default by road type; capped in a roundabout and on a lane shared by both directions.
- **Turns.** `nextLinks` never turns back while there is another way on: not into the other carriageway of a divided road, and into the same road only at a dead end. OSM turn restrictions are not in the world file.

`ts/simulation/flow/routing.ts` finds the exits (dead ends of `secondary` and larger roads that can be driven out of) and builds one `RouteTree` per exit by free-flow time. A car only looks up `nextLink[link]`; nothing searches for a path per car.

`createDemand(...)` (`ts/simulation/flow/demand.ts`) turns buildings into `Trip`s. A building sends one car per `areaPerCar` m² of ground, at most `maxCarsPerBuilding`; the fraction of a car is drawn by lot, so small houses send their share. It opens onto the nearest road within 150 m that is not a motorway, a trunk road, a link road or a roundabout, and leaves in the direction and to the exit that take the least time. Departure times follow `peakShape`: a triangle with its top at `windowPeak`, a sharper peak, or an even flow. Buildings without a road or without a route are counted, not dropped silently.

- **The hours.** Houses are left from 7:00 to 8:00 with a peak at 7:20. This follows the traffic counts of the Ministry of Transport (data.gov.il, 2020 on): the junctions of Israel are busiest from 7:30 to 8:30, the ways out of Ashkelon from 6:45 to 7:45.
- **Against the counts.** The two counted ways from Ashkelon to road 4 (Ben Gurion and Begin) carry 2761 cars in their busiest hour, the model 2373, 14 % less. But the real flow stays high all morning (9954 cars from 6:00 to 10:00, 3343 in the model), and about as many cars come into the city as leave it. The model has neither those nor the through traffic of road 4.
- **Shares of the exits** (`exitShares`). By default everybody takes the fastest exit. With shares, `balanceExits` looks for the seconds each exit has to count extra until the drivers choose them in the wanted numbers (Sinkhorn's algorithm, in rounds that cool down). So each car still takes a near exit, as far as the shares allow; a draw by weight alone sent half the city against the other half and ended in gridlock.
- **Closed roads** (`closed` in `buildRouteTrees`). Nobody may turn into a closed link, but who lives there can drive out of it.
- **The same cars in every scenario.** Cars and departure times are drawn before the routes matter, also for buildings without a way out. So with one seed, two runs differ only by what the user changed.

`FlowEngine` (`ts/simulation/flow/flowEngine.ts`) moves the cars in fixed steps of `TICK_SECONDS` of model time, so the result does not depend on the playback speed: `advance(seconds)` only decides how many steps run. Distances are in metres, not in world pixels. The pedals follow the Intelligent Driver Model (`ts/simulation/flow/carFollowing.ts`).

- **No overlap.** The formula keeps the distance by itself; `#room` is the guarantee for the cases it cannot foresee (two cars side by side at a merge). Every step first decides for all cars from the same moment, then moves them.
- **Across links.** The first car of a lane looks along its own route for the next car and for slower roads. A car that turned off still blocks its old lane until its rear is clear.
- **Houses.** A car waits at home (`CarState.Waiting`) until the street has a gap that the next car can still brake for.

**Lanes.** The cars of a lane form one list; a lane id counts through all links (`LanePlan.firstLane`).

- **Which lane leads where** (`lanePlan.ts`). The world file has no turn lanes, so `compileLanes` derives them: the left lane turns left, the right one right, and every lane that goes on goes straight. Where a road gets narrower, the left lane ends. A ring may be left from any lane, across the others. `planRouteLanes` tells for every lane how many metres it stays right for one exit (`reach`); a wrong lane on a road shorter than 20 m is not entered at all, because there is no time to leave it.
- **Changing lanes** (`laneChange.ts`). From 100 m before its lane becomes wrong (per lane to cross) a car looks for a gap, and from 60 m on the car behind lets it in, once per car: so two lanes that become one take turns. Overtaking needs a gain in acceleration that `followingAcceleration` shows, and never leads into a lane that soon becomes wrong. No change makes another car brake harder than 3 m/s², or 1.5 m/s² for overtaking.
- **Too late.** A car that stands 10 s at the end of a wrong lane may turn from there. `JunctionControl` lets it cut across the other lanes when nobody is in the way; `lateTurns` counts these.
- **On the map.** The engine puts a car into its new lane at once; `laneShift(car, behind)` says how far it still has to drive over, and the follower in the old lane keeps its distance until that is done.

**Junctions.** `compileTrafficControl(network, { lights, givesWay })` (`trafficControl.ts`) works out the rules once per city, and the engine takes them as an optional argument.

- **Movements** (`junctions.ts`). A `Movement` is one way through a junction, from one link into the next. Two of them cross when their ends alternate around the junction. `precedence` says who goes first: a light, then a ring, then the bigger road; a "give way" or "stop" sign puts a road below all without one, and a left turn comes after the oncoming cars. Cars that enter the same road in two lanes do not meet, unless each wants the lane of the other. A car that can meet nobody has no movement and asks for nothing.
- **Passes** (`junctionControl.ts`). A car asks for a pass while it can still brake comfortably. It gets one when no crossing car holds one, when the cars it merges with leave a gap, and when there is room behind the junction. Cars with precedence ask first; that is all precedence does, so crossing cars never meet, whatever the rules say. A car gives its pass back when it cannot use it: the car ahead stands, or the road behind the junction has filled up.
- **Wide junctions.** Where two divided roads cross, four short links form a ring between the carriageways. Four cars that wait there, one on each, would lock each other in for good, so `insideJunction` marks links under 32 m that lead back to themselves over at most three others: a car asks for the whole way through at once, waits before the junction until it gets it, and keeps it until it is out. Its claims carry the precedence of the road it comes from.
- **Waiting.** A car at its line makes a claim that others respect. Where two roads merge in a jam they take turns, and after 40 s of waiting a car is let in by everybody. The waiting time starts again only when the car has crossed, not when it gets a pass: otherwise two cars can hand the pass to each other forever.
- **Nobody is locked in.** A car that waits 120 s in front of a free road simply goes, and `freedCars` counts it. The panel shows the count as an error of the simulation. It is 0 on `Ashkelon_city`; `bundledCityRun.test.ts` and "a town full of cars" keep it there.
- **Lights** (`ts/world/traffic/signalPlan.ts`, see [World Editor](WorldEditor.md#traffic-lights-tsworldtraffic)). The same rules as on every other page, but here the lights know the cars: a green lasts 7 to 40 s, as long as cars keep coming, and a road where nobody waits gets no turn. The run has lights of its own, because it plays faster than the world; the page shows their colours.
- **Two lights in one junction.** The road between two carriageways often has a light of its own, in the phase of the crossing road, and no room for a car before it. A car that came in on green ignores that one and clears the junction. One that came in without a light waits before the junction and counts as a car at the second light, so its turn comes. Without this rule a few cars stood at a green light forever in Acre and Kfar Saba.

`RushHourRun` (`ts/simulation/flow/rushHourRun.ts`) holds these parts together for one world. `restart(settings)` keeps the network and the routes and makes new trips from a new random source, so the same settings and seed give the same morning (`?seed=<n>`, 1 by default). `problem` says why a world has no rush hour: a hand-drawn world has no road types, so it has no exits.

**Comparing two runs.** `run.record` holds the settings and the metrics of a run; `restart` makes new metrics, so a kept record stays as it was. `compareRuns(kept, current)` (`runComparison.ts`) compares both up to the same minute, because a run under way has lost less than a finished one; when both are finished it compares the whole mornings. The per-road change comes from `lostByLink`, which each point of the history keeps.

**Where the time is lost.** `FlowMetrics` (`flowMetrics.ts`) looks at all cars once per model second. A car loses the share of its road's speed that it does not reach, so a standing car loses the whole second. That includes waiting at a red light and speeding up after it.

- **Two sums per road.** `lost` is where the cars were; it colours the roads. `blamed` is the road whose END held them up: from a full road the search goes on to the road its first car waits for, up to the head of the queue. Without that, the streets full of a queue would outrank the junction that causes it. Cars that cannot leave their houses count for the head too.
- **A queue** is a row of cars below 45 % of the road's speed with gaps under 20 m, whose first car stands within 40 m of the light or the end of its road, or right behind the queue of the next one. The blame goes on to the next road while both are full, even if their cars happen to move; the length is measured only while they stand.
- **Places** (`worstPlaces.ts`). Roads that end within 60 m of each other are one place. Its cause is read from the map: a light, the entry to a ring, fewer lanes, two roads into one, a fork, or another junction. Street names follow the signage language (`streetNameOf`).
- **Cost.** One look takes about 0.13 ms on `Ashkelon_city`, a few per cent of the five steps it covers. The grid of lost time needs the place of every car, so it is fed every fifth second.

### Rush Hour page (`ts/simulator/rushHour/`)

`RushHourSimulator extends SimulatorShell`. It calls `useRealTimePacing()`, so ×1 is real time on every screen, and passes `speed / SIMULATION_FPS` seconds to the run in every `update()`.

- **Start is the pause.** The run waits for Start, which is the shell's pause; `setPaused` is overridden so that the playback bar, the phone button and the panel always agree. A finished run starts again, and a world with a `problem` stays paused.
- **Settings are locked while a run is on.** They would change cars that have already left. Reset unlocks them.
- **Drawing.** `CarPlacement` puts each car in the middle of its lane, or between two lanes while it changes, between its front and rear bumper, so a long bend and a turn at a junction (a curve of up to 8 m on each side) both look right. A car is drawn between its last two steps, because a step is 0.2 s long. From zoom 4 on, cars are rectangles of at least 4 × 7 screen px, with one `fill` per colour and the jams on top.
- **Colours compare a car with the speed of its road** (`speedBands.ts`): 30 km/h is free on a 30 street and a jam on a motorway.
- **Lights.** After `world.update()` the page writes the colours of the run into `light.state`, so the picture shows what the cars obey.
- **Jams tab.** Once a second the page asks for `run.worstPlaces(8)` and `metrics.history`. The rows of the list are reused, so a list that is sorted anew does not swallow a click. A row takes the map to its place, and the same numbers are pins on the map. "Speed" colours each road by the average speed since the start; "Lost time" is the heatmap in its `'lostTime'` measure.
- **City picture** (`cityPicture.ts`). From zoom 8 on, roads and markings come from bitmaps (`TileCache`); see [Performance.md](Performance.md#bitmaps-for-a-whole-city-tilecache). Lights, trees and buildings are drawn in every frame.
- **Closing a road.** "Close a road" makes the next presses on the map close or open the nearest road (`run.roadAt`). A two-way road is closed in both directions; the two sides of a divided road are two roads. Every change makes a new morning.
- **Keep this run** compares every later run with the kept one: a table, a second line in the chart, and the map coloured by change (blue = less time lost, red = more). The kept run, the closed roads and the shares belong to one world and go when another is loaded.
- **Not on this page:** the 3D view, the occupancy heatmap and saving.

### Simulation time is stepped in `update()`, never in `draw()`

`World.update()` advances the world by one simulation step (today: `TrafficLights.step()`, the traffic-light clock, `1 / SIMULATION_FPS` s per step). Every host calls it exactly once per step — training world mode, traffic, human-backprop, race, the landing preview, and the world editor's `animate()` — so the render-interval setting and repaints (resize, `pause()`) cannot change how long a light lasts, and a paused simulator freezes lights together with cars. `IWorld.update()` is part of the shared world interface (`SimpleWorld.update()` is a no-op). `World.draw()` must stay free of simulation state changes; lights are `'off'` until the first step.

### Training state lives in `TrainingSession`, not in the panel

`TrainingSession` (`ts/simulation/genetics/trainingSession.ts`, DOM-free, unit-tested in plain Node) owns the population (`cars`, KEYS car first), `bestCar`, `bestPool`, `prevPoolCars`, `iteration`, `maxDistancePassed`, the genetic step (`initializeCars` / `nextGeneration` / `newTraining`) and the stored pool (`storedPool()` cached until the session changes it, `save(selectedIndices)` → `{ persistFailed, selected }`, `storePool`, `discardPool`). Its state is read-only getters; settings come in as plain objects (`setSettings(TrainingSettings)`, `setCarConfig(CarInfo)`). `<training-panel>` is its view: `renderStats(stats)`, `renderPool({ rows, storedPool, poolSize, carConfig })`, `setIdleEnabled`, the parameter inputs (`getSettings` / `setTrainingParams(partial)` / `getCarSettings` / `setCarSettings`) and seven listeners (`setNextGenerationListener`, `setNewTrainingListener`, `setSaveListener`, `setDiscardListener`, `setIdleToggleListener`, `setSettingsChangeListener`, `setCarConfigChangeListener`); it wires itself on connect — there is no `configure()`. `TrainingSimulator` joins them: a mode strategy calls `startSession({ evaluateFitness, onCarsCreated })`; the simulator prefills the panel (`resolveInitialTrainingConfig`), copies the panel's settings and car config into the session before every new population, re-selects the pool every frame and renders the pool view every `POOL_VIEW_REFRESH_INTERVAL` (15) frames. Strategies read `this.#parent.session.*`. The alert on a refused save and the `.car` downloads are page code, not session code.

### Human Backpropagation mode

`html/human-training.html` is a standalone single-car simulator (`HumanBackpropSimulator extends SimulatorShell`) with no AI population or gene pool. The lesson and the learning are described in [NeuralNetwork.md § Human Backpropagation Mode](NeuralNetwork.md#human-backpropagation-mode). Learning and autopilot are `latchOnly` toggles owned by `KeyboardManager`, not checkboxes: a checkbox stole the focus and broke the `L` shortcut. Idle frames are not sampled for the accuracy, so it freezes instead of falling to 0. An edited car waits for **Rebuild the car**, which keeps the brain when its layers are unchanged.

### Human-backprop collaborators

`HumanBackpropSimulator` delegates two pieces of bookkeeping to DOM-free classes in `ts/simulator/humanTraining/`. `AccuracyTracker` (`accuracyTracker.ts`) owns the rolling `ACCURACY_WINDOW_SIZE = 120` non-idle-sample window, the per-channel match flags (`currentMatch`, fed to the network visualizer's match rings) and returns an `AccuracyPanelUpdate | null` per frame; the simulator calls `resetWindow()` on new brain / autopilot change / crash / restart drive. `BrainAutoSave` (`brainAutoSave.ts`) owns the every-60-updates save cadence and the `HUMAN_TRAINED_CAR_KEY = 'humanTrainedCar'` key; it takes `{ getCarInfo, storage, onSaved, onSaveFailed? }` (storage is injected, so it is unit-testable without `localStorage`), `tick()` runs once per update, a refused write (quota exceeded / storage blocked) is caught and reported through `onSaveFailed` instead of throwing into the frame loop, and `saveNow()` (manual Save, crash, `beforeunload`) does not reset the cadence counter. Both are unit-tested in `tests/unit/simulator/humanTraining/`.

### Heading of a new car in the traffic simulator

`TrafficSimulator.#headingAt()` takes the direction of the lane under the click (`laneDirectionAt()`, `ts/world/generation/worldGenerator.ts`) and converts it to a heading via `carAngleFromDirection()` (`ts/math/direction.ts`), so a new car drives with its lane on both sides of a two-way road; holding R turns it around. "Add cars" still puts cars on the centreline of a two-way road, each with a random direction.

### Tracking car drives viewport/camera/sensors/NN viz

toolbar tracking mode resolves a single tracked car each frame. **Keys**: KEYS car wins (`trackingKeys=true` → KEYS `showSensor`, its brain in the network visualizer). **Best**: `TrainingSimulator.getBestTrackingCar(bestCar)` returns `bestPool[toolbarPanel.trackingCarIndex] ?? bestCar` — used as viewport track target, 3D camera subject, network-visualizer brain, and `drawSimulatorCars(..., sensorCar)` so sensor rays follow the picked pool rank (not always #1). Prev/next picker (`#bestTrackingCarPicker`) lives in `<world-setup>` / `ToolbarModeControls`; label refreshed from the pool each stats update.

### Blocking modals hold the simulation through the shell

`TrainingInitModalElement` and `HumanTrainingConfigModalElement` are the two real blocking modals. Their simulators call the shell's `setModalOpen(true)` before `modal.open()` and `setModalOpen(false)` in `onStart`/`onCancel`; it maps to `FrameLoop.suspend()`/`resume()`, so no `update()` runs and the shell skips its world redraw while the modal is up. It is a boolean, not a counter, because the modal can be re-opened from the keyboard while already open. A new blocking modal uses the same call — do not add a private `#modalOpen` flag with `isPaused()`/`draw()` overrides. See [docs/Simulators.md](docs/Simulators.md) "Blocking modal pause pattern".
