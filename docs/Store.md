# Store System

The Store system provides preloaded assets (worlds, cars) that are bundled with the application and available immediately on all pages.

## Architecture

```
store/
├── manifest.json          # Lists the world and car files, with each world's size, road count and start/target flags
├── world/
│   └── path_finding.world # Pure JSON world data
└── car/
    └── right_hand_rule_racer.car  # Pure JSON car data
```

### Components

| File                                    | Role                                                                                                                                                                       |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ts/store/types.ts`                     | Type definitions (`StoreWorldEntry`, `StoreCarEntry`, `LocalStorageEntry`, `LoadedWorldEntry`, `LoadedCarEntry`, `WorldListEntry`, `UnifiedWorldEntry`, `UnifiedCarEntry`) |
| `ts/store/storeManifest.ts`             | `parseStoreManifest(raw)` — tolerant reader of `manifest.json` (both world-entry formats)                                                                                  |
| `scripts/store-manifest.mjs`            | `npm run store:manifest` — rewrites the manifest from the files; `npm run check:repo` fails while they disagree                                                            |
| `ts/store/storeManager.ts`              | Singleton: fetches the manifest + cars, fetches a world body on first use, holds user-loaded assets + editor world, manages active selection by id                         |
| `ts/ui/organisms/storePanel.ts`         | `<store-panel>` custom element — read-only viewer/manager for the landing page                                                                                             |
| `ts/ui/organisms/storePanelTemplate.ts` | HTML template for the panel                                                                                                                                                |

### Asset sources

The store aggregates assets from three sources. Each selectable entry carries a
prefixed **id** so selection is unambiguous across sources:

| Source     | World id           | Car id             | Origin                                          |
| ---------- | ------------------ | ------------------ | ----------------------------------------------- |
| **loaded** | `loaded:<genId>`   | `loaded:<genId>`   | User-loaded `.world` / `.car` files             |
| **editor** | `editor`           | —                  | World saved by the world editor (`editorWorld`) |
| **store**  | `store:<filename>` | `store:<filename>` | Bundled assets from `manifest.json`             |

`getAllWorlds()` / `getAllCars()` return entries ordered **loaded → editor →
store**, so the user's own files surface first. A world row (`WorldListEntry`)
has no body: name, source, start/target flags, `roadCount`, `bytes`.

### Data Flow

```
manifest.json → StoreManager.init() → lists the worlds from the manifest (no world file is fetched)
                                     → fetches + parses the cars (via CarLoader.parseCarFile)
                                     → auto-selects first world if none active

StoreManager.initWithActiveWorld()   → init(), then the body of the selected world
mgr.loadWorldData(id)                → fetches + validates one world body, once; later calls
                                       answer from memory; two callers at once share the request
```

**World bodies are lazy.** The bundled city world is 10.6 MB; every page used to
download and parse all six worlds to show six names. Now:

- The landing page fetches the manifest and the cars. Its Store panel lists every
  world from the manifest; the live preview fetches the one world it draws.
- The five app pages start with `initWithActiveWorld()`, so the selected world is
  in memory and `getActiveWorld()` stays synchronous. `getActiveWorld()` returns
  `null` for a bundled world whose body has not been fetched.
- Picking a world in the toolbar fetches its body and only then calls the page's
  `onWorldSelected(entry)`. If the body cannot be loaded, the previous selection
  is restored and the user is told. A later pick wins over a slower earlier one.
- A fetched body is the truth: its flags and road count replace the manifest's.
- A manifest entry that is only a file name (the first format) is still accepted;
  that world is fetched during `init()` to learn its flags, as before.

> **Cars are not auto-selected.** The store starts with no active car so the
> race can run with just the player car. The user selects cars explicitly.

Pages access the active selection via:

```typescript
await StoreManager.initWithActiveWorld(); // Called once in the page entry before constructing the app
const worldData = StoreManager.getActiveWorld(); // Static convenience (the body fetched above)
const other = await StoreManager.loadWorldData('store:mirror.world'); // Any other world, on demand
const carData = StoreManager.getActiveCar(); // First active car (or null)
const cars = StoreManager.getActiveCars(); // All active cars (multi-select)
const allCars = StoreManager.getAllCars(); // Every selectable car across all sources
```

> Worlds and cars are **selected in the in-page World Setup toolbar** (`<world-setup>`),
> not in the landing-page `<store-panel>`. Its world and car buttons (top
> left) open pickers that list every entry from `getAllWorlds()` / `getAllCars()`. The Live
> Traffic Jam and Training pages use a **single-select** car selector; the Race
> page uses **multi-select**.

## Adding New Assets

1. Place the file in `store/world/` or `store/car/`, or let `npm run import:city`
   make the world of a city there ([OSM Import](OSMImport.md))
2. Run `npm run store:manifest`. It appends the new file to `store/manifest.json`
   (existing order is kept — the first world is the default selection) and
   writes each world's metadata:
   ```json
   {
     "worlds": [
       {
         "file": "my_new_world.world",
         "bytes": 15701,
         "roads": 23,
         "hasStart": true,
         "hasTarget": false
       }
     ],
     "cars": ["right_hand_rule_racer.car", "my_new_car.car"]
   }
   ```
   Run it again after editing a bundled world: `npm run check:repo` fails while
   the manifest and the files disagree.
3. The file will be automatically loaded and appear in the Store panel on the main page

## File Formats

### World Files (`.world`)

Pure JSON object with the world state:

```json
{
  "graph": { "points": [...], "segments": [...] },
  "envelopes": [...],
  "roadBorders": [...],
  "buildings": [...],
  "trees": [...],
  "laneGuides": [...],
  "markings": [{ "type": "start", ... }, { "type": "target", ... }],
  "zoom": 1.5,
  "offset": { "x": 100, "y": -200 }
}
```

### Car Files (`.car`)

Pure JSON object matching the `CarInfo` interface:

```json
{
  "acceleration": 0.08,
  "maxSpeed": 8,
  "friction": 0.04,
  "physicsModel": "arcade",
  "sensor": { "rayCount": 2, "rayLength": 350, "raySpread": 0.8, "rayOffset": -0.4 },
  "brain": { "levels": [...] }
}
```

## Active Selection

The active world and car(s) are persisted to localStorage as **ids** (see the
id scheme in [Asset sources](#asset-sources)):

- `store:activeWorld` — id of the active world (single-select)
- `store:activeCar` — JSON array of active car ids (multi-select, or empty)

Cars support **multiple active selections or none**. The relevant API:

```typescript
mgr.getActiveWorldId(): string | null;   // active world id
mgr.setActiveWorldId(id): void;          // select a world by id
mgr.getActiveCarIds(): string[];         // all selected car ids
mgr.setActiveCarIds(ids): void;          // replace the car selection
mgr.toggleActiveCarId(id): void;         // add if absent, remove if present
mgr.getActiveCars(): CarInfo[];          // all selected cars' data
```

Legacy values are normalized for backward compatibility: a bare filename id is
read as `store:<filename>`, and a plain-string `store:activeCar` value is read
as a single-element selection.

## User-loaded assets

Files loaded at runtime via the toolbar's file pickers are stored separately
from bundled store assets:

- `loadedWorlds` — `LoadedWorldEntry[]` = `{ id, name, data }[]`
- `loadedCars` — `LoadedCarEntry[]` = `{ id, name, data }[]`

`addLoadedWorld(name, data)` / `addLoadedCar(name, data)` persist to
localStorage when the file fits. On `QuotaExceededError` the entry is kept
**in memory only** for the session (lost on refresh) so oversized files still
work. Loading a file does **not** auto-select it.

The world editor's saved world lives under the `editorWorld` key (renamed from
the legacy `world` key, with one-time migration in `init()`).

When a page loads:

1. StoreManager initializes (fetches manifest + cars + the selected world's body, hydrates loaded assets + editor world)
2. The page reads the active world/car(s) by id from StoreManager
3. World mode falls back to `getEditorWorld()` when no store/loaded world is active

## Landing Page Panel

The `<store-panel>` on `index.html` is a **read-only viewer/manager** — selection
happens in the World Setup toolbar, not here. It displays three tabs:

| Tab              | Shows                                                                                                                                                                                                                                     |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Worlds**       | Selected (✓), Name, Source (loaded/editor/store), start marker, target marker                                                                                                                                                             |
| **Cars**         | Selected (✓), Name, Source, hidden layers, maxSpeed, acceleration, friction, rayCount, rayLength, raySpread                                                                                                                               |
| **LocalStorage** | Key name, size, export/delete actions (tracks `bestPool`, `raceCars`, `editorWorld`, `loadedWorlds`, `loadedCars`, `humanTrainedCar`, `store:activeWorld`, `store:activeCar`, `sim:worldLayers`, `editor:worldLayers`, `markerThreshold`) |

**Mobile layout (≤ 768 px, `styles/pages/_mobile.css`):** the tab buttons drop
their text label (`.store-tab-label`) down to icon + count only, and the Worlds /
Cars "Selected" column swaps its text header for a compact check icon
(`.store-th-label` hidden, `.store-th-icon` shown) and shrinks to just fit the
radio button. The template (`storePanelTemplate.ts`) wraps each tab caption in a
`.store-tab-label` span and renders the Selected header as
`<span class="store-th-label">Selected</span>` plus a desktop-hidden
`<app-icon class="store-th-icon" name="check">`.

## Backward Compatibility

- **WorldLoader** still parses old `const world = World.load({...})` format when loading files manually via file picker
- **CarLoader** still parses old `let carInfo = {...}` format when loading files manually
- The `/saves/` folder contains the retained `tel-aviv-osm-data.json` OSM import
  fixture; user-saved files can still be loaded manually via the file picker
- The legacy `world` localStorage key is migrated to `editorWorld` on first init

---

## Reference notes

Detailed notes that used to live in `AGENTS.md`. `AGENTS.md` keeps the rule each one supports as one line; the reasoning, the names and the history are here.

### Bundled worlds are listed from the manifest and fetched on use

`store/manifest.json` holds `{ file, bytes, roads, hasStart, hasTarget }` per world (written by `npm run store:manifest`, `scripts/store-manifest.mjs`; `check:repo` fails when it disagrees with the files; read by `parseStoreManifest` in `ts/store/storeManifest.ts`, which still accepts a bare file name — such a world is fetched at init to learn its flags). `StoreManager.init()` fetches the manifest and the cars, never a world. `getAllWorlds()` returns `WorldListEntry` rows WITHOUT a body; `loadWorldData(id)` / `loadWorldEntry(id)` fetch, validate and keep one body (concurrent callers share the request; a failure is `null` and can be retried); `getWorldData(id)` / `getActiveWorld()` are synchronous and answer only from memory. The five app entries start with `StoreManager.initWithActiveWorld()` so the selected world is in memory; the landing page uses `init()` and its preview fetches the one world it draws. The world picker (`assetSelectors.ts`) awaits the body before calling `onWorldSelected(entry)`, restores the previous selection and tells the user when it cannot be loaded, and lets a later pick win. `UnifiedWorldEntry` = `WorldListEntry` + `data`.

### Tracked `localStorage` keys

All `localStorage` keys (the table in `AGENTS.md`, declared in `LS_KEYS`) are tracked by the landing-page `<store-panel>` LocalStorage tab (`SM_TRACKED_LS_KEYS` in `ts/store/storeManager.ts`), where they can be exported or deleted. Array-backed keys (`bestPool`, `raceCars`, `loadedWorlds`, `loadedCars`, `store:activeCar`) show an item count via `SM_ARRAY_LS_KEYS`.
