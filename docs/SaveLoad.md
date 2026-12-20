# Save & Load System

The project uses two persistence mechanisms: browser localStorage for training state, and file-based I/O for sharing worlds and trained cars.

---

## LocalStorage Persistence

### Current Storage Schema

| Key                  | Type                 | Content                                                      | Written By                    |
| -------------------- | -------------------- | ------------------------------------------------------------ | ----------------------------- |
| `bestPool`           | `CarInfo[]`          | Array of top-K car configs with brains + physics             | TrainingManager.save()        |
| `raceCars`           | `CarInfo[]`          | Cars loaded via the race "Load car(s)" button (race-only)    | Race.#handleCarsLoaded        |
| `editorWorld`        | World JSON           | World saved by the world editor (was the legacy `world` key) | WorldEditor.save()            |
| `loadedWorlds`       | `LoadedWorldEntry[]` | User-loaded `.world` files (`{ id, name, data }`)            | StoreManager.addLoadedWorld() |
| `loadedCars`         | `LoadedCarEntry[]`   | User-loaded `.car` files (`{ id, name, data }`)              | StoreManager.addLoadedCar()   |
| `store:activeWorld`  | `string`             | Id of the active world (`store:`/`loaded:`/`editor`)         | StoreManager                  |
| `store:activeCar`    | `string[]`           | JSON array of active car ids (multi-select)                  | StoreManager                  |
| `humanTrainedCar`    | `CarInfo`            | Human-backprop trained brain + config (single car)           | HumanBackpropSimulator        |
| `sim:worldLayers`    | Visibility object    | Simulator per-layer visibility preference                    | SimulatorShell                |
| `editor:worldLayers` | Visibility object    | World-editor per-layer visibility preference                 | WorldEditor                   |
| `markerThreshold`    | `string`             | Phone-camera marker detection threshold                      | MarkerDetector                |

> **Id scheme:** `store:activeWorld` and `store:activeCar` store prefixed **ids**,
> not bare filenames: `store:<filename>` for bundled assets, `loaded:<genId>` for
> user-loaded files, and `editor` for the editor world. Legacy bare-filename
> values are normalized to `store:<filename>` on read.
>
> **Quota fallback:** `loadedWorlds`/`loadedCars` are persisted only when they
> fit; on `QuotaExceededError` the entry is kept in memory for the session
> (lost on refresh). The legacy `world` key is migrated to `editorWorld` once on
> first init.

> **Race vs. training pool separation:** The race reads `bestPool` read-only as
> one of its AI car sources, but its own "Load car(s)" button writes to the
> separate `raceCars` key and never overwrites `bestPool`. The simulator/training
> mode is the sole owner of `bestPool`. The `store:activeCar` key now holds a JSON
> array of ids (multiple cars may be active, or none); a legacy plain-string
> value is still read as a single-element selection.

### `bestPool` Format

```json
[
  {
    "maxSpeed": 3.24,
    "acceleration": 0.01,
    "friction": 0.002,
    "width": 25,
    "height": 63,
    "hiddenLayers": [6],
    "physicsModel": "arcade",
    "sensor": {
      "rayCount": 5,
      "rayLength": 150,
      "raySpread": 1.5707963267948966,
      "rayOffset": 0,
      "stateAware": false
    },
    "brain": {
      "levels": [
        {
          "inputs": [0, 0, 0, 0, 0, 0],
          "outputs": [1, 0, 1, 0, 0, 1],
          "biases": [-0.23, 0.45, -0.67, 0.12, -0.89, 0.34],
          "weights": [[-0.5, 0.3, ...], ...]
        },
        {
          "inputs": [1, 0, 1, 0, 0, 1],
          "outputs": [1, 1, 0, 0],
          "biases": [0.1, -0.2, 0.4, -0.6],
          "weights": [[...], ...]
        }
      ]
    }
  },
  // ... more pool members
]
```

Each entry is a complete `CarInfo` — physics config + sensor config + trained brain. This allows reproducing the exact car behavior.

> The optional `sensor.stateAware` field (defaults to `false` when absent) enables unified state-aware sensor readings per ray, changing the brain's input-layer size (`rayCount*2 + 1` when true, else `rayCount + 1`). It is settable from the training UI via the "State Aware" checkbox in the init modal and the live training panel. Existing `.car` files without the field remain valid and drive identically; `brainsCompatible()` rejects brain swaps across the two input sizes. See [Physics](Physics.md#traffic-light-perception).

> The optional `physicsModel` field (`'arcade' | 'realistic'`, defaults to `'arcade'` when absent) selects the movement formulas — braking, engine taper, drag, and steering — described in [Physics § Movement Model](Physics.md#movement-model). It does not change the brain's input/output shape, so a trained brain loads and drives identically regardless of which model is selected; only the driving _feel_ changes. Existing `.car`/`bestPool` files without the field remain valid and drive exactly as before (`'arcade'`).

---

## Legacy Migration

Older versions stored brains and car config separately. On first load, `loadPoolFromStorage()` auto-migrates:

### Legacy Keys

| Key           | Old Content                 | Migration Action                    |
| ------------- | --------------------------- | ----------------------------------- |
| `bestBrain`   | Single `NeuralNetwork` JSON | Combined into `bestPool[0].brain`   |
| `bestBrains`  | `NeuralNetwork[]` JSON      | Each becomes a pool entry's brain   |
| `bestCarInfo` | `CarInfo` (no brain field)  | Used as base config for all entries |

### Migration Logic (`storageManager.ts`)

```typescript
function loadPoolFromStorage(fallbackConfig?: CarInfo): CarInfo[] {
  // 1. Try unified key
  const stored = localStorage.getItem('bestPool');
  if (stored) return JSON.parse(stored);

  // 2. Legacy migration
  const legacyBrains = localStorage.getItem('bestBrains');
  const legacyBrain = localStorage.getItem('bestBrain');
  const legacyConfig = localStorage.getItem('bestCarInfo');

  if (legacyBrains || legacyBrain) {
    let brains = legacyBrains
      ? JSON.parse(legacyBrains)
      : [JSON.parse(legacyBrain)];

    const baseConfig = legacyConfig
      ? JSON.parse(legacyConfig)
      : fallbackConfig || DEFAULT_CONFIG;

    // Combine each brain with the base config
    const pool = brains.map((brain) => ({ ...baseConfig, brain }));

    // Write unified key, remove legacy keys
    localStorage.setItem('bestPool', JSON.stringify(pool));
    localStorage.removeItem('bestBrain');
    localStorage.removeItem('bestBrains');
    localStorage.removeItem('bestCarInfo');
    return pool;
  }

  return [];
}
```

Migration is transparent — happens automatically on first access. Legacy keys are deleted after successful migration.

---

## File Formats

### World Files (`.world`)

**Format**: Pure JSON object. Two schema versions exist; the loader accepts both.

#### v2 (lean) — current

The editor now writes a **lean** world file that stores only must-have data plus
a compact decoration block. Derived road geometry is **dropped** and rebuilt on
load, and trees/buildings are stored as lightweight references rather than baked
polygons. This shrinks files ~10–70× (e.g. `barnea` ~25 MB → ~0.35 MB).

```jsonc
{
  "version": 2,
  "graph": { "points": [...], "segments": [...] }, // must-have (source of truth)
  "roadWidth": 100, "roadRoundness": 10,
  "buildingWidth": 150, "buildingMinLength": 150, "spacing": 50, "treeSize": 160,
  "buildingSource": "generated", // "osm" when buildings are real OSM footprints
  "markings": [...],      // authored, must-have
  "corridors": [...],     // authored, must-have
  "zoom": 1, "offset": { "x": 0, "y": 0 },

  "decoration": {
    "treeSeed": 123456,          // reproduces the canopy prototype SET
    "treePrototypeCount": 8,     // N prototypes generated from the seed
    // instances: position + prototype index (p) + scale (s) + render type (t)
    "trees": [ { "x": 5712.6, "y": 3738.9, "p": 3, "s": 1.04, "t": 0 }, ... ],
    // footprint points + height; `n` = OSM house number (optional)
    "buildings": [ { "poly": [[x,y],[x,y],...], "h": 200, "n": "12" }, ... ]
  }
}
```

- **Dropped and rebuilt on load** (deterministic functions of the graph):
  `envelopes`, `roadBorders`, `laneGuides`, `separatorBorders`. `World.load()`
  calls `WorldGenerator.generateRoads()` to rebuild them.
- **Tree prototypes**: `buildTreePrototypes(treeSeed, treePrototypeCount)` (in
  `ts/world/items/tree.ts`, using the seeded `mulberry32` PRNG) reproduces a
  small set of canopy noise profiles. Each tree instance references one by index
  (`p`), plus a per-instance scale (`s`) and render type (`t`: `0` classic round,
  `1` conifer, `2` broadleaf cluster). No 32-point polygon is stored per tree.
- **Buildings**: `{ poly, h }` — footprint points + height; the `Polygon`
  (and its internal `segments`) is rebuilt on load via `Building.loadFootprint`.
  OSM-imported buildings also carry `n` (the `addr:housenumber` string) when
  present, drawn on the roof at close zoom.
- **`buildingSource`**: `'osm'` when the buildings are real OSM footprints (from
  an import), else `'generated'`. Additive — absent on legacy/v1 files → loaded
  as `'generated'`. When `'osm'`, `World.load()` keeps the saved footprints and
  generation never regenerates buildings (roads/trees may still rebuild). See
  [WorldEditor → Real building footprints](WorldEditor.md#real-building-footprints).
- Serialization is driven by `World.toJSON()`; loading by `World.load()`.

#### What each part writes

Every part of a world has its own explicit serializer; no live object is handed
to `JSON.stringify`, so a field added to a class does not change the file
format by accident. A persisted field must be added to the serializer **and**
its loader.

| Part     | Serializer          | Keys written                                                                                                                     |
| -------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Point    | `toXY(point)`       | `x`, `y`                                                                                                                         |
| Segment  | `Segment.toJSON()`  | `p1`, `p2`, `oneWay`, `separated`, plus each metadata key that is set (`SEGMENT_METADATA_KEYS` order)                            |
| Graph    | `Graph.toJSON()`    | `points`, `segments`                                                                                                             |
| Marking  | `Marking.toJSON()`  | `type`, `center`, `directionVector`, `width`, `height`, plus `anchor` (`p1`, `p2`, `offset`, `lateral`, `flipped`) when anchored |
| Corridor | `Corridor.toJSON()` | `skeleton`, `borders`, `openStart`, `openEnd` (each segment as `p1`, `p2`)                                                       |
| Building | `toFootprint()`     | footprint points, `h`, optional `n` (house number)                                                                               |
| Tree     | `toInstance()`      | position, size, prototype                                                                                                        |

Not written, because no loader reads it: a marking's `support`, `polygon` and
`borders`, a light's `state`, a point's `z` and OSM node `id`. Files saved
before this change carry those fields and still load — the loaders ignore
them. Re-saving a bundled world shrinks it (the city world to ~78% of its
size; its markings section to ~20%).

The segment metadata fields are defined once, in `SEGMENT_METADATA_KINDS`
(`ts/math/primitives/segment.ts`), which drives the `Segment` constructor,
`Segment.toJSON()`, `Graph.load()` and `Graph.hash()`.

#### v1 (legacy) — still loadable

Old files carry the full baked geometry (`envelopes`, `roadBorders`,
`laneGuides`, per-tree canopy polygons, buildings with `segments`). Detected by
the **absence** of `version`/`decoration`. `World.load()` loads them, rebuilds
road geometry, and converts trees into the prototype model — so **re-saving a v1
file emits v2**. Because v1 canopies were baked, exact tree silhouettes differ
slightly after conversion; positions and counts are preserved.

#### Migration script

`scripts/migrate-worlds.mjs` (Node, no deps) converts committed `store/world/*.world`
files from v1 to v2 in place. Run the dry mode first to preview the changes; the
script is idempotent and skips files already at v2.

```bash
node scripts/migrate-worlds.mjs --dry   # preview size reductions
node scripts/migrate-worlds.mjs         # migrate in place
```

**Parsing** (WorldLoader):

```typescript
const worldInfo = JSON.parse(content.trim());
```

### Car Files (`.car`)

**Format**: Plain JSON matching the `CarInfo` interface:

```json
{
  "maxSpeed": 3.24,
  "acceleration": 0.01,
  "friction": 0.002,
  "width": 25,
  "height": 63,
  "hiddenLayers": [6],
  "physicsModel": "arcade",
  "sensor": { "rayCount": 2, "rayLength": 350, "raySpread": 0.8, "rayOffset": -0.4 },
  "brain": { "levels": [...] }
}
```

Parsed by `CarLoader.parseCarFile()`.

### OSM Data Files (`.json`)

**Format**: Standard Overpass API JSON export. The query must end with `out body;`
(not `out skel;`) so that node tags survive — the importer reads
`highway=traffic_signals` / `crossing` / `stop` / `give_way` node tags to place
road markings (lights, crossings, stops, give-ways). See
[World Editor → Node marking import](WorldEditor.md#node-marking-import-traffic-lights-crossings-stops-give-ways).

```json
{
  "elements": [
    { "type": "node", "id": 12345, "lat": 31.6, "lon": 34.5, "tags": { "highway": "traffic_signals" } },
    { "type": "way", "id": 67890, "nodes": [12345, ...], "tags": { "highway": "primary" } }
  ]
}
```

---

## Validation of loaded files

`.world` and `.car` files are shared between users, so nothing is trusted
until it has passed a validator:

| Module                         | Function                                  | Checks                                                                                                                                                                                                   |
| ------------------------------ | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ts/world/worldSchema.ts`      | `parseWorldInfo(raw)`                     | JSON object with a road graph of numeric points/segments; numeric parameters; known `buildingSource`; `version` not newer than `WORLD_SCHEMA_VERSION`. Unusable markings are dropped, the world is kept. |
| `ts/car/carSchema.ts`          | `parseCarInfo(raw)`                       | Numeric physics and sensor fields (a numeric string is refused), whole non-negative `rayCount`, optional `hiddenLayers` / `physicsModel` / `stateAware`, structurally sound brain.                       |
| `ts/world/loader/loadWorld.ts` | `loadWorld(raw)`, `loadWorldOrEmpty(raw)` | Validate, then build the `World`; never throw. Page hosts use `loadWorldOrEmpty`, which shows why a world was refused and continues with an empty one.                                                   |

Both validators return a `ParseResult` (`{ ok: true, value }` or
`{ ok: false, error }`); the file pickers show the `error` to the user. They run
when a file is picked, when a bundled asset is fetched, and when `StoreManager`
starts (an unusable stored entry is skipped, not deleted, so it can still be
exported or removed in the Store panel).

**Versions.** `World.toJSON()` writes `version: WORLD_SCHEMA_VERSION` (3). On
load, each step in `WORLD_MIGRATIONS` (`ts/world/world.ts`) newer than the
file's version runs in order; a file from a newer build is refused.

**Storage.** All `localStorage` access goes through `ts/storage/localStore.ts`
(`LS_KEYS` registry; writes return `false` when refused). A loaded file too
large for storage is usable until the page reloads and is reported as such.

## WorldLoader (`ts/world/loader/worldLoader.ts`)

### Responsibilities

- Binds to an existing file input element (`#loadWorldInput`) provided by the page
- Reads `.world` files when user selects them
- Parses the world data (pure JSON)
- Invokes a callback with the parsed world info

### Usage

```typescript
new WorldLoader((worldInfo) => {
  this.world = World.load(worldInfo);
  // ... reinitialize everything with new world
});
```

### Integration

The `<world-setup>` custom element contains a hidden file input with `id="loadWorldInput"`. WorldLoader binds to this element by ID. Just instantiate `new WorldLoader(callback)` after the panel is in the DOM.

---

## CarLoader (`ts/car/loader/carLoader.ts`)

### Responsibilities

- Finds or creates a file input element (`#loadCarInput`)
- Supports `multiple` file selection
- Parses each file (pure JSON)
- Returns array of all successfully parsed `CarInfo` objects
- Provides static utility methods

### Usage

```typescript
// Training/simulator: loaded cars become the training pool
new CarLoader((carInfos: CarInfo[]) => {
  if (carInfos.length === 0) return;
  savePoolToStorage(carInfos); // writes 'bestPool'
  // ... restart training with new brains
});

// Race: loaded cars become the race-only list (never touches 'bestPool')
new CarLoader((carInfos: CarInfo[]) => {
  if (carInfos.length === 0) return;
  saveRaceCars(carInfos); // writes 'raceCars'
  // ... restart race with the loaded cars
});
```

> **Note:** All `bestPool` writes go through `savePoolToStorage()` in `storageManager.ts`.
> The race uses `saveRaceCars()` / `loadRaceCars()` for its separate `raceCars` key
> and never writes `bestPool`.

### Static Helpers

```typescript
// Parse a single file content string
CarLoader.parseCarFile(content: string): CarInfo | null;

// Check if all cars in a pool have matching physics params
CarLoader.allParamsMatch(cars: CarInfo[]): boolean;

// Compare two car configs (ignoring brain)
CarLoader.compareCarParams(a: CarInfo, b: CarInfo): boolean;

// Group cars by matching physics + sensor params (incl. stateAware)
CarLoader.compareCarInfoParams(a: CarInfo, b: CarInfo): boolean;
```

`compareCarInfoParams` now also compares `sensor.stateAware`, so cars
differing only in state awareness are not grouped together (their brains have
incompatible input-layer sizes).

---

## Save Operations

### Training Manager → Save (💾 button)

```typescript
// TrainingSession.save(selectedPoolIndices) — the panel's Save button reaches it
// through TrainingSimulator, which shows the alert and downloads the files:
const topCars = getSortedAICars(cars, evaluateFitness).slice(0, poolSize);
const persistFailed = pool.length > 0 && !savePoolToStorage(pool);
return { persistFailed, selected }; // selected pool rows → downloadCarFiles
```

Persists the current generation's top-K performers to localStorage.

### Training Manager → Save Car to File

```typescript
saveCarToFile(): void {
  const bestCarInfo = this.bestCar.toInfo();
  const blob = new Blob([JSON.stringify(bestCarInfo, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  // Trigger download as .car file
}
```

Downloads the best car as a `.car` JSON file that can be loaded later or shared.

### World Editor → Save

```typescript
// Serializes the world through World.toJSON() (explicit, plain data)
const worldData = JSON.stringify(world);
// Trigger download as .world file (pure JSON, no wrapper)
```

### Discard (🗑️ button)

```typescript
discardStoredPool(): void {
  localStorage.removeItem('bestPool');
  localStorage.removeItem('bestBrain');     // Legacy cleanup
  localStorage.removeItem('bestBrains');    // Legacy cleanup
  localStorage.removeItem('bestCarInfo');   // Legacy cleanup
}
```

### Race Cars (`raceCars`)

Cars loaded via the race "Load car(s)" button are persisted separately from the
training pool:

```typescript
function loadRaceCars(): CarInfo[]; // reads 'raceCars' (or [])
function saveRaceCars(cars: CarInfo[]): void; // writes 'raceCars' (removes key if empty)
```

The `raceCars` key is tracked by the store's localStorage panel, where it can be
exported or deleted alongside `bestPool` and `world`.

---

## Status Indicators

The Training Manager panel shows colored dots indicating localStorage sync state:

### Storage Status

| Color | Meaning                           |
| ----- | --------------------------------- |
| Green | `bestPool` exists in localStorage |
| Red   | No stored pool                    |

### Pool Status

| Color  | Meaning                                           |
| ------ | ------------------------------------------------- |
| Green  | Stored pool size matches current pool size config |
| Orange | Stored pool size differs from config              |
| Red    | No stored pool                                    |

### Car Config Status

| Color  | Meaning                                               |
| ------ | ----------------------------------------------------- |
| Green  | All stored car params match current UI control values |
| Orange | At least one parameter differs                        |
| Red    | No stored car config                                  |

---

## Data Flow Summary

```
┌─────────────────────────────────────────────────────────────┐
│                    TRAINING SESSION                          │
│                                                             │
│  Cars drive → Best selected → Pool formed → Save to LS     │
│                                                             │
│  localStorage['bestPool'] ←──── savePoolToStorage(top K)    │
│         │                                                   │
│         └──── loadPoolFromStorage() ────→ Next generation   │
└─────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────┐
│                    FILE SHARING                              │
│                                                             │
│  Save Car → .car file (JSON) → Share with others           │
│  Load Car → Parse .car → Store in pool → New training      │
│                                                             │
│  Save World → .world file → Share maps                     │
│  Load World → Parse → World.load() → New simulation        │
└─────────────────────────────────────────────────────────────┘
```

---

## Saved Files Reference (`saves/`)

The repository retains one raw OSM import fixture in this folder. World and car
assets are bundled under `store/`, while user-created files can be loaded
manually through the file picker.

| File                     | Type | Description                       |
| ------------------------ | ---- | --------------------------------- |
| `tel-aviv-osm-data.json` | OSM  | Raw OpenStreetMap data (Tel Aviv) |

---

## Store System (`store/`)

Preloaded assets bundled with the application. See [Store.md](Store.md) for full documentation.

| File                                  | Type  | Description                       |
| ------------------------------------- | ----- | --------------------------------- |
| `store/world/circle.world`            | World | Bundled circuit world (pure JSON) |
| `store/car/right_hand_rule_racer.car` | Car   | Default racer car (pure JSON)     |

Pages no longer use `<script src="/saves/...">` tags. Instead, `StoreManager.initWithActiveWorld()` loads the manifest, the bundled cars and the selected world, and provides them synchronously to all app pages; other bundled worlds are fetched when picked.

---

## Reference notes

Detailed notes that used to live in `AGENTS.md`. `AGENTS.md` keeps the rule each one supports as one line; the reasoning, the names and the history are here.

### Untrusted files are validated at the door

`.world` / `.car` files are shared between users and re-read from `localStorage`. `parseWorldInfo(raw)` (`ts/world/worldSchema.ts`) and `parseCarInfo(raw)` (`ts/car/carSchema.ts`) return `ParseResult<T>` (`ts/math/serialization.ts`): the typed value, or a reason the UI shows. They run at every ingress — the file pickers (`readWorldFile` / `readCarFile`), the bundled-asset fetch, and `StoreManager` start-up (an unusable stored entry is skipped with a warning, not deleted). Numbers must be real numbers (a numeric string is refused), a marking of an unknown type is dropped without losing the world, and a car / raw OSM JSON offered as a world is named for what it is. Page hosts never call `World.load` on stored data: they call `loadWorldOrEmpty(raw)` (`ts/world/loader/loadWorld.ts`), which falls back to an empty world and tells the user, so a bad world cannot stop a page from booting. `prebuildWorld(raw)` in the same module builds that world ahead of time in slices (see [Performance.md](Performance.md), "Time-sliced world loading"); `loadWorldOrEmpty` then returns the prebuilt world for the same `raw` object, and behaves exactly as before when there is none.

### World file version + migrations

`WORLD_SCHEMA_VERSION` (`ts/world/worldSchema.ts`, currently 3) is what `World.toJSON()` writes. `World.load` runs every step of `WORLD_MIGRATIONS` (in `world.ts`, ordered by `toVersion`) whose `toVersion` is above the file's version (absent = 1), and refuses a file with a HIGHER version instead of treating it as legacy. To change the format: bump the constant and append a step — never edit an existing one.

### One `localStorage` module

`ts/storage/localStore.ts` (base layer) holds the key registry `LS_KEYS` (+ `LEGACY_LS_KEYS`, `TOOLBAR_COLLAPSED_PREFIX`), from which the Store panel's tracked-key list derives, and `readString` / `readJson` / `writeString` / `writeJson` / `remove`. Reads never throw (blocked storage and corrupt JSON read as "nothing saved"); writes return `false` when the browser refuses them — callers decide how to tell the user. A loaded file that does not fit is returned with `persisted: false`, stays usable until reload, and is never written as the stored selection (`StoreManager` keeps that selection in memory).

### Explicit save format

nothing live reaches `JSON.stringify`. `World.toJSON()` composes `Graph.toJSON()` (`points` as `{x, y}`, `segments` via `Segment.toJSON()`: `p1`, `p2`, `oneWay`, `separated` + each set metadata key), `Marking.toJSON()` (`type`, `center`, `directionVector`, `width`, `height`, + `anchor` when anchored) and `Corridor.toJSON()` (`skeleton`, `borders`, `openStart`, `openEnd`); buildings and trees already had `toFootprint()`/`toInstance()`. Derived geometry (marking polygons/borders/support, light state, point `z`, OSM node ids) is not written — the loaders never read it, and old files that carry it still load. A new persisted field must be added to the matching `toJSON()` AND its loader; a new public field on a class is no longer saved by accident. `toXY(point)` (`ts/math/serialization.ts`) is the one saved form of a point. Exact key sets are pinned by `tests/unit/world/worldSerialization.test.ts` and `tests/unit/math/graph/graphSerialization.test.ts`.
