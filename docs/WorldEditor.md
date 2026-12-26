# World Editor & Environment

The `ts/world/` directory contains the procedural world generation system, interactive editing tools, traffic management, environmental items, and road markings.

---

## World Generation (`ts/world/world.ts`)

The `World` class is intentionally lean: it holds the class structure, all world
properties, the `draw` function and the static loader. The procedural
generation logic lives in a dedicated `WorldGenerator`
(`ts/world/generation/worldGenerator.ts`), and corridors are a standalone
`Corridor` class (`ts/world/corridor.ts`).

### Class Structure

```typescript
class World implements IWorld {
  // Configuration
  graph: Graph; // Road network (nodes + edges)
  roadWidth: number; // Default: 100
  roadRoundness: number; // Default: 10 (arc points per envelope end)
  buildingWidth: number; // Width of building footprints
  buildingMinLength: number; // Minimum building side length
  spacing: number; // Gap between buildings and roads
  treeSize: number; // Base tree radius

  // Tree decoration (reproducible prototype set, referenced by instances)
  treeSeed: number; // seeds the canopy prototype set
  treePrototypeCount: number; // number of prototypes generated from the seed
  treePrototypes: TreePrototype[]; // per-vertex noise profiles (not serialized directly)

  // Generated geometry (rebuilt on load; NOT saved in the lean v2 file)
  envelopes: Envelope[]; // Road surface shapes
  roadBorders: Segment[]; // Outer edges of roads (merged)
  separatorBorders: Segment[]; // Hard-separation center lines (collision)
  buildings: Building[]; // Generated structures
  trees: Tree[]; // Placed vegetation
  laneGuides: Segment[]; // Center-lane guidance lines (for markings)
  markings: Marking[]; // Traffic signs, lights, crossings

  // Simulation
  trafficLights: TrafficLights;
  corridors: Corridor[]; // Authored or generated drivable paths
  cars: Car[]; // Active vehicles
  bestCar: Car | null;

  // Viewport state (saved/loaded with world)
  zoom?: number;
  offset?: Point;

  // Convenience: first corridor (or null), kept for race/training callers
  get corridor(): Corridor | null;

  // Methods
  generate(opts?: { roads?; buildings?; trees? }): void; // delegates to WorldGenerator
  generateCorridor(start: Point, end: Point, extendEnd?: boolean): void;
  addCorridor(corridor: Corridor): void;
  getCollisionBorders(): Segment[]; // roadBorders + separators + corridors
  static load(info: any): World;
  toJSON(): object; // lean v2 serialization (see SaveLoad.md)
  draw(ctx, options: WorldDrawOptions): void;
}
```

### Generation split (staged `WorldGenerator`)

`WorldGenerator` exposes independently callable stages so cheap geometry can be
refreshed continuously while expensive placement runs only on demand:

- `generateRoads(world)` — **cheap, deterministic**: envelopes, `roadBorders`,
  `laneGuides`, `separatorBorders`. Safe to run on every graph edit.
- `generateBuildings(world)` — **expensive**: O(n²) footprint collision filter.
- `generateTrees(world)` — **expensive**: rejection sampling; ensures the tree
  prototype set exists, then assigns each instance a prototype/type/scale.
  Candidate positions and variants both come from one stream seeded by
  `world.treeSeed`, so the same roads, buildings and seed always give the same
  trees (regenerating an unchanged world no longer reshuffles them). Saved
  files store the tree instances, so existing worlds load unchanged.
- `reanchorMarkings(world)` — re-anchors markings to the (possibly edited) graph.
- `generate(world, opts?)` — convenience that runs a chosen subset of stages
  (`{ roads?, buildings?, trees? }`, all default `true`) + `reanchorMarkings`.

**Lazy generation in the editor:** graph edits call only
`generateRoads` + `reanchorMarkings` (fast); the expensive item placement is
rebuilt exclusively via the **`regenerate` Regenerate items** action in the World Layers
panel. When items become outdated after a graph edit, the regenerate button is
tinted ("stale") until rebuilt.

---

## World Layers toolbar (`<world-layers-toolbar>`)

The **Layers** menu of the tool rail is the
`<world-layers-toolbar>` (`ts/ui/molecules/worldLayersToolbar.ts` +
`worldLayersToolbarTemplate.ts` beside it). It gives independent **visibility**
control over each world layer, one named switch per layer, plus the
`regenerate` "Keep items up to date" switch:

| Icon (`<app-icon>`) | Layer       | Draws                                                       |
| ------------------- | ----------- | ----------------------------------------------------------- |
| `road`              | `roads`     | envelopes, road borders, lane/dash/arrow/separator markings |
| `traffic-light`     | `markings`  | stop/yield/light/crossing/parking/start/target              |
| `corridor`          | `corridors` | authored corridors                                          |
| `pin`               | `itemBases` | flat building footprints + tree base circles (placeholders) |
| `tree`              | `trees`     | rendered pseudo-3D trees                                    |
| `building`          | `buildings` | rendered pseudo-3D buildings                                |

- Visibility is a **local editor preference** persisted to `localStorage` under
  `editor:worldLayers` — it is **not** saved into the world file.
- Rendering honors the mask via `WorldDrawOptions.layers` (a
  `Partial<WorldLayerVisibility>` merged over `DEFAULT_LAYER_VISIBILITY` in
  `World.draw()`). Visibility toggles never trigger generation.
- The graph editor overlay (nodes + edges) is **not** a togglable layer — it is
  always drawn in the editor since it is the primary editing surface.
- `DEFAULT_LAYER_VISIBILITY` is a **runtime** const in `ts/world/types.ts`, so
  every page that loads `world.js` must also load `js/world/types.js` before it
  (world/simulator/race/traffic pages).
- The same `<world-layers-toolbar>` is reused by the **training** and **traffic**
  simulators (not race). There, shared handling lives in `SimulatorShell`
  (persisted under `sim:worldLayers`, the `regenerate` Items group hidden via
  `hideItems()`), and hiding `trees`/`buildings` applies to **both** the
  top-down 2D view (`world.draw` `layers`) and the 3D camera view
  (`camera.render` `showTrees`/`showBuildings`).
- The toolbar also hosts an **"Overlays"** group with a `heatmap` **traffic congestion
  heatmap** toggle, used only by the simulators. The editor calls
  `hideOverlays()` to hide the group (it has no live traffic to record). See
  [Simulators → Spatial Congestion Heatmap](Simulators.md#spatial-congestion-heatmap-tsmathheatmapgridts--tsrenderingheatmaprendererts).

## Tree types & prototypes (`ts/world/items/tree.ts`)

A `Tree` no longer bakes a canopy polygon. It references a reproducible
`TreePrototype` (per-vertex noise, built from a seed via `buildTreePrototypes`)
plus a per-instance render `type`, `scale` and prototype index. Three render
styles exist:

- **Type 0 — classic**: stacked noisy round canopy (the original look, now
  driven by the prototype noise rather than `center.x`).
- **Type 1 — conifer/pine**: a small trunk under stacked narrowing triangular
  tiers, darker green.
- **Type 2 — broadleaf cluster**: overlapping lobes forming a bushy olive crown.

All types expose a round `base` polygon for collision, the `itemBases` layer,
and the camera's `extrudeTreeShapes`. `Tree.toInstance()` serializes to the
compact `{ x, y, p, s, t }` form (see SaveLoad.md).

---

## Road Generation Pipeline

```
Graph segments (each carries optional lanes / highwayType / name metadata)
    │
    ▼ (wrap each in Envelope with per-segment width = lanes × LANE_WIDTH_PX)
Envelopes[] (rounded rectangles around each road segment, variable width)
    │
    ▼ (Polygon.union — merge overlapping shapes)
roadBorders[] (clean outer edges only — no internal boundaries)
    │
    ▼ (half-width envelopes along same segments)
laneGuides[] (center-lane markers for marking placement)
```

### Per-segment road width

Each segment's envelope width is computed from its lane count:

```typescript
const LANE_WIDTH_PX = 50; // ts/math/worldUnits.ts
function getSegmentRoadWidth(segment: Segment): number {
  return (segment.lanes ?? 2) * LANE_WIDTH_PX;
}
```

Segments without OSM metadata (hand-drawn or legacy worlds) default to 2 lanes
→ 100px, matching the original `world.roadWidth`. OSM-imported motorways (4
lanes) render at 200px, service roads (1 lane) at 50px. Building setback uses
the same per-segment width so wider roads get more clearance.

### Step 1: Envelope Creation

Each graph segment is wrapped in an Envelope with its per-segment width and the configured `roadRoundness`:

```typescript
for (const segment of this.graph.segments) {
  this.envelopes.push(
    new Envelope(segment, getSegmentRoadWidth(segment), this.roadRoundness),
  );
}
```

Result: overlapping "pill-shaped" polygons where roads intersect.

### Step 2: Polygon Union

All envelope polygons are merged via `Polygon.union()`:

```typescript
this.roadBorders = Polygon.union(this.envelopes.map((e) => e.polygon));
```

This removes internal edges between overlapping roads, producing clean outer road borders only. Intersections become smooth joined areas.

### Step 3: Lane Guides

Each graph segment contributes one guide per lane, at each lane center:

```typescript
// Simplified from wgGenerateLaneGuides in worldGenerator.ts
for each segment in graph.segments:
  laneCount = segment.lanes ?? (segment.oneWay ? 1 : 2)
  for k in 0..laneCount-1:
    // Lane center offset from road center
    offset = (k + 0.5) * LANE_WIDTH_PX - halfRoadWidth
    p1 = segment.p1 + perpDir * offset
    p2 = segment.p2 + perpDir * offset

    if segment.oneWay:
      guide = Segment(p1, p2)  // ALL lanes point WITH traffic flow
    else:
      guide = k < max(1, floor(lanes / 2)) ? Segment(p2, p1) : Segment(p1, p2)
```

Canonical convention: `directionVector()` is the lane's true travel direction —
cars face ALONG the guide (via `carAngleFromDirection`):

- **Two-way roads**: traffic keeps right, so the left half of the lanes points
  p2→p1 and the right half p1→p2. An odd lane goes to p1→p2, as in the Rush
  Hour network; a single lane points p2→p1. `laneDirectionAt(segment, point)`
  gives the direction of the lane under a point.
- **One-way roads**: ALL lanes point p1→p2 (the traffic flow direction).

The old half-width envelope union placed guides at ±¼-road-width — only correct
for 2-lane roads.

These guide segments are used for:

- Marking placement (stop signs, traffic lights snap to lane guides)
- Lane marking rendering (dashed center lines)

### Step 4: One-Way Arrows

One-way arrows use **chain-aware placement**: connected one-way segments are grouped into chains and arrows are evenly spaced (~200 px) along the total chain. On OSM-imported maps, this gives continuous arrow spacing across intersections instead of resetting per segment. Each arrow renders as a shaft line + filled triangular head, pointing in the segment's own p1→p2 traffic direction even when the placement walk traverses it backward. Placements are computed by `ts/world/oneWayArrows.ts` and cached in `World.#oneWayArrowCache` keyed by the world's graph revision.

---

## Building Generation (`wgGenerateBuildings`)

```
1. Create wider envelopes around road segments
   width = roadWidth + buildingWidth + spacing × 2
   → Defines the "building zone" around each road

2. Union these wider envelopes → extract guide segments
   → These are the potential building placement lines

3. Place building supports along guide segments
   - Walk along each guide at regular intervals
   - Minimum spacing enforced between supports
   - Each support is a short segment perpendicular to the guide

4. Convert supports to rectangular polygons (building footprints)
   - Each support → Building with random height variation

5. Filter out invalid buildings:
   - Overlaps road borders? → Remove
   - Overlaps other buildings? → Remove
   - Too close to road? → Remove
   - Inside another building? → Remove
```

### Building Parameters

| Parameter           | Effect                                  |
| ------------------- | --------------------------------------- |
| `buildingWidth`     | How deep buildings extend from the road |
| `buildingMinLength` | Minimum length of building footprint    |
| `spacing`           | Gap between buildings and road edge     |

---

## Tree Generation (`wgGenerateTrees`)

Uses rejection sampling to place trees in valid positions:

```
1. Define valid placement zone:
   - NOT on roads (outside road borders)
   - NOT inside buildings
   - Near roads or buildings (not isolated in empty space)

2. Attempt random placements (many iterations):
   For each attempt:
     - Random position within world bounds
     - Check constraints:
       a. Minimum distance from other trees (prevent clustering)
       b. Must be within proximity of a road or building
       c. Cannot overlap road borders
       d. Cannot overlap building footprints
     - If all pass: place tree with randomized size

3. Each tree gets:
   - Random size within [treeSize × 0.5, treeSize × 1.5]
   - Fixed height (200 units for 3D rendering)
   - Simple circular base polygon for collision
```

---

## Corridors (`ts/world/corridor.ts`)

A `Corridor` is a standalone, drivable path through the road network. It is a
reusable world object with its own consistent draw style, used both by the
world editor (authored, multiple per world, saved with the world) and by the
race game / training simulator (built on the fly between start and target).

```typescript
class Corridor {
  borders: Segment[]; // Collision walls of the path
  skeleton: Segment[]; // Center-line, used for progress measurement
  openStart: boolean; // Start cap removed (open / tunnel)
  openEnd: boolean; // End cap removed (open / tunnel)

  static fromPath(skeleton, roadWidth, roadRoundness, options): Corridor;
  static load(info): Corridor;
  draw(ctx, { color, width }): void; // single source of truth for styling
}
```

`Corridor.fromPath` unions road envelopes along the `skeleton`. When `openStart`
or `openEnd` is set, the rounded end-cap border segments at that endpoint are
removed so cars can pass straight through — this lets several corridors be
chained into a longer path (e.g. a tunnel on a large map). The `extendEnd`
option pushes the closing cap beyond the target (used by the race game so the
finish line is reachable) independently of `openEnd`.

`World.generateCorridor(start, end, extendEnd?)` builds a single corridor and
replaces `world.corridors` with it. `World.addCorridor(corridor)` appends one
(used by the corridor editor). Every corridor's `borders` are included in
`World.getCollisionBorders()` alongside `roadBorders` and `separatorBorders`.

**Corridor usage:**

- **Borders**: Define the drivable area (cars that leave are damaged)
- **Skeleton**: Center-line path for measuring how far a car has traveled (fitness in world mode)

---

## Hard-Separation Roads

A two-way road segment can be marked as **hard-separated** (a solid white
center line that cars cannot cross), modelled like the existing one-way flag:

- `Segment.separated: boolean` (4th constructor arg, serialized in the graph).
- `WorldGenerator` collects the center lines of `separated && !oneWay` segments
  into `world.separatorBorders`, which act as collision borders.
- `World.draw` renders separated two-way roads with a **solid** white center
  line instead of the usual dashed lane separator.

---

## OSM Import & Lane Metadata

For the step-by-step Overpass Turbo workflow and a reusable raw-data example,
see [OpenStreetMap Import](OSMImport.md).

The OSM importer (`ts/math/osm-importer/osm.ts`) converts raw OpenStreetMap JSON
(from [Overpass Turbo](https://overpass-turbo.eu/)) into the project's
`Point`/`Segment` graph. In addition to the road geometry, it now extracts and
stores **per-way metadata** on each `Segment`:

> **Landing-page deep link.** The World Editor card on `index.html` has an
> **Import from OpenStreetMap** button linking to `html/world.html?import=osm`.
> When that query param is present, `ts/world/entry.ts` starts a fresh graph
> (`worldEditor.dispose()`) and opens the OSM import panel immediately
> (`worldEditor.openOsmPanel()`), so users can paste Overpass data without first
> opening the editor and finding the toolbar button.

### Non-blocking import (time-sliced generation + progress overlay)

Large OSM imports used to freeze the tab (and trip the browser's "page
unresponsive" dialog) because the whole pipeline — JSON parse → OSM parse →
marking placement → road/building/tree generation — ran in one synchronous
burst. It is now **cooperatively time-sliced** and driven by a full-screen
progress overlay (`<generation-progress>`, `ts/ui/molecules/generationProgress.ts`):

1. `WorldEditor.parseOsmData()` is `async` (a thin delegate to the
   `WorldEditorOsmImporter` collaborator, `ts/world/editors/worldEditorOsmImport.ts`,
   which owns the OSM panel and import routine). It shows the overlay **first**
   (label "Reading data…"), yields a frame so it paints, then runs
   `JSON.parse` (native, unavoidably synchronous — the one remaining hard block
   for enormous pastes; a Web Worker would be needed to offload it).
2. `Osm.parseRoadsChunked(data)` — a generator that yields a `[0, 1]` progress
   fraction at every loop boundary (element partition, node→Point conversion,
   way→Segment conversion, marking assembly). `Osm.parseRoads()` remains a thin
   synchronous drain wrapper for tests and non-UI callers. The prefix is a
   **single-pass partition** of `data.elements` into nodes/ways with the
   geographic bounds computed inline — no more double `.filter()` or
   `Math.min(...hugeArray)` spread (which risked a call-stack overflow).
3. Marking placement (`expandDirectionalMarking`, which scans every segment per
   stop/yield seed) yields to the browser every few markings.
4. `World.generateAsync({ roads, buildings, trees, onProgress })` runs the
   geometry stages time-sliced (see [Math → time-sliced generation](Math.md#time-sliced-world-generation)).

The runner is `runChunkedGenerator(gen, onProgress, budgetMs = 12)`
(`ts/world/generation/generationProgress.ts`): it pumps the generator, calling
`onProgress` with each yielded fraction and returning control to the browser
(via `setTimeout(0)`) whenever a slice exceeds the ~12 ms budget. The **♻️
Regenerate items** action uses the same `World.generateAsync` path
(`{ roads: false, buildings: true, trees: true }`). A `#generating` guard blocks
re-entrant runs, and the overlay blocks interaction while active.

### Real building footprints

When the Overpass export includes `building=*` ways, the importer uses the
**real building outlines** instead of the procedurally-generated road-frontage
boxes:

- **Overpass query.** The **Copy Filter** button copies a query whose union now
  includes `way["building"]({{bbox}})` alongside the drivable-road ways, and
  ends with `>; out body;` recursion so every way's nodes (and thus footprint
  coordinates) are present. Parsing tolerates exports with **no** building ways
  (older filters) — then the world falls back to generated buildings.
- **Math-layer parse.** `Osm.parseRoadsChunked` emits
  `OsmBuildingFootprint { points, height?, houseNumber? }` primitives (no
  `Building` import — math-layer isolation). Only closed rings (first node ==
  last, or ≥3 distinct points) are kept. `height` is derived in world px from
  the `height` tag (metres → px) or `building:levels` × a per-level constant; if
  **neither tag is present** it falls back to `estimateBuildingHeightPx()` — a
  footprint-area estimate (bigger footprint → more storeys, clamped to
  `[1, 8]` levels, plus a deterministic ±1-level jitter hashed from the first
  vertex) so untagged buildings don't all render at one height. `houseNumber`
  is the trimmed `addr:housenumber` tag, drawn centred on the roof by
  `Building.draw()` only when zoomed in past `HOUSE_NUMBER_MAX_ZOOM = 6`.
  Multipolygon `relation[building]` holes and `building:part` are out of scope
  (v1).
- **`World.buildingSource: 'osm' | 'generated'`.** After parsing, if any
  footprints were returned, `WorldEditorOsmImporter.parse()` sets
  `world.buildings` from them and flags `world.buildingSource = 'osm'`; with no
  building ways it stays `'generated'`. This flag is serialized in the world
  save (additive — absent → `'generated'` on load) so imported footprints
  survive save/reload without regeneration.
- **Source-aware generation.** All building-generation entry points
  (`World.generate`, `World.generateAsync`, `WorldGenerator.generateBuildings`,
  the editor's ♻️ Regenerate-items / auto-regen path) **skip building
  generation when `buildingSource === 'osm'`** — so editing a road after an OSM
  import never wipes the real footprints (roads/trees still regenerate). Only
  unbuilt trees mark the Regenerate button stale for an OSM world.
- **Buildings stay decorative** — cars collide only with road borders, never
  buildings, so this is purely visual (2D map + 3D race camera, which renders
  imported footprints flat-roofed; see [Camera → Buildings](Camera.md#buildings-extrudebuildingshape)).

### Per-way metadata

| Tag               | Segment field    | Notes                                                                                                                 |
| ----------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------- |
| `highway`         | `highwayType`    | Road classification — drives envelope fill color                                                                      |
| `name`            | `name`           | Rendered as a label on the map at zoom > 0.4                                                                          |
| `name:en`         | `nameEn`         | English name fallback when `name` has non-Latin characters                                                            |
| `lanes`           | `lanes`          | Total lane count — drives per-segment road width                                                                      |
| `surface`         | `surface`        | Surface material (stored, not yet used for rendering)                                                                 |
| `maxspeed`        | `maxSpeed`       | Parsed to a number (km/h); drives speed-limit signs                                                                   |
| `maxspeed:type`   | `maxspeedType`   | Speed-limit source; infers `maxSpeed` via lookup table                                                                |
| `oneway`          | `oneWay`         | `yes` / `-1` (reverse) / `lanes=1` / `junction=roundabout`                                                            |
| `junction`        | `roundabout`     | `roundabout` → one-way + stored as boolean flag                                                                       |
| `ref`             | `ref`            | Road reference number — rendered as shield sign                                                                       |
| `destination`     | `destination`    | Exit destination text — rendered as gantry sign on `_link`                                                            |
| `destination:ref` | `destinationRef` | Exit destination ref — included in gantry sign                                                                        |
| `bridge`          | `bridge`         | `yes` → bridge rendering: drop shadow, concrete deck overlay, parapet railings, guardrail posts, and expansion joints |
| `layer`           | `layer`          | Elevation layer (parsed to int)                                                                                       |
| `lane_markings`   | `laneMarkings`   | `no` → skips lane markings on that segment                                                                            |
| `parking:left*`   | `parkingLeft`    | Left-side parking → widens the road envelope on the left (border after the parking lane)                              |
| `parking:right*`  | `parkingRight`   | Right-side parking → widens the road envelope on the right (border after the parking lane)                            |

### Lane count defaults

When a way has no explicit `lanes` tag, the importer infers a default from the
`highway` type:

| Highway type                                                      | Default lanes  |
| ----------------------------------------------------------------- | -------------- |
| `motorway`, `trunk`                                               | 4              |
| `motorway_link`, `trunk_link`                                     | 2              |
| `primary`, `secondary`, `tertiary`, `residential`, `unclassified` | 2              |
| `primary_link`, `secondary_link`, `tertiary_link`                 | 1              |
| `service`, `living_street`, `track`                               | 1              |
| unknown                                                           | oneWay ? 1 : 2 |

### Per-segment road width

`WorldGenerator.generateRoads` sizes each envelope as
`segment.lanes * LANE_WIDTH_PX` (where `LANE_WIDTH_PX = 50`, defined in
`ts/math/worldUnits.ts`). At 14px/m, 50px ≈ 3.57m — matching real-world lane
widths. Hand-drawn segments and legacy worlds without metadata default to 2
lanes (100px), preserving the original `world.roadWidth` look.

### Multi-lane rendering

Roads with 3+ lanes draw N-1 internal lane dividers (parallel lines offset from
the segment centerline at each lane boundary):

- **One-way roads**: all dividers are thin dashed lines; direction arrows are
  also drawn.
- **Two-way roads**: the center-most divider follows the existing convention
  (solid if `separated`, dashed otherwise); other dividers are thin dashed
  same-direction lines.

Roads with 1-2 lanes use the original center-line logic (arrows / solid /
dashed) unchanged.

### Highway-type coloring

Road envelope fill color varies by `highwayType`:

| Highway type        | Fill color |
| ------------------- | ---------- |
| `motorway`          | `#888`     |
| `motorway_link`     | `#888`     |
| `trunk`             | `#998877`  |
| `trunk_link`        | `#998877`  |
| `primary`           | `#B5774A`  |
| `primary_link`      | `#B5774A`  |
| `secondary`         | `#B0A060`  |
| `secondary_link`    | `#B0A060`  |
| `tertiary`          | `#CCC`     |
| `tertiary_link`     | `#CCC`     |
| `service`           | `#AAA`     |
| `living_street`     | `#AAA`     |
| `unclassified`      | `#BBB`     |
| other / residential | `#BBB`     |

### Node marking import (traffic lights, crossings, stops, give-ways)

The importer converts tagged OSM **nodes** into road markings. These nodes carry
their tags only when the Overpass query outputs node bodies, so the filter ends
with `out body;` (not `out skel;`, which strips tags). Because they all lie on
the highway ways, no extra query is needed.

| OSM node tag              | App marking | Placement                           |
| ------------------------- | ----------- | ----------------------------------- |
| `highway=traffic_signals` | `Light`     | Approach arm, at the stop line      |
| `highway=crossing`        | `Crossing`  | Zebra across the road, at the node  |
| `highway=stop`            | `Stop`      | Per approach lane, at the stop line |
| `highway=give_way`        | `Yield`     | Per approach lane, at the stop line |
| `parking:*` (way tag)     | _(none)_    | Segment property → widens envelope  |

`Osm.parseRoads()` returns four `OsmMarkingPlacement[]` arrays (`lights`,
`crossings`, `stops`, `yields`; each `{ center, directionVector, width, height? }`
— plain math primitives, so the math layer never imports the world-layer marking
classes). `WorldEditor.parseOsmData()` builds a `Light`/`Crossing`/`Stop`/`Yield`
per placement, `setAnchor`s it, and pushes onto `world.markings` **in place**
(the `TrafficLights` holds that array reference and reads the lights from it). `markingLoader` already handles all four types for save/load.

**Crossings** are symmetric zebra lines, so they are simply oriented **across**
the road at the node (via `throughAxis`, the two most-opposite neighbours) and
drawn there — width = full road (`lanes * LANE_WIDTH_PX`).

**Anchors.** `Marking.setAnchor()` binds a marking to the road it stands on, and
`reanchor()` turns it along that road. In a junction the nearest road may be the
crossing one, so a road that runs the way of the marking (within 45 degrees) and
has the marking on it goes first. Before that, some signs and lights of imported
junctions were turned by 90 degrees; `bundledCities.test.ts` checks every sign of
every city in the store.

**Parking** differs from the four node markings above: OSM tags parking as a
**way-side attribute** (`parking:right*` / `parking:left*` / `parking:both*`,
and the legacy `parking:lane:*`), not a discrete node, and it is a **road
geometry property, not a marking**. `hasParkingSide()` detects the tagged
side(s) per way (a value of `no`/`none` counts as absent) and records
`parkingLeft` / `parkingRight` on the `Segment` metadata (reverse one-ways swap
the sides). During road generation, `getSegmentEnvelopeGeometry()` widens the
collision/asphalt envelope by one `PARKING_LANE_WIDTH_PX` per parking side and
shifts it (via the `Envelope` `lateralOffset`) toward that side, so the road
border sits **after** the parking lane — a training car can pull into the
parking without the sensor crashing on a border. The driving lane guides are
unchanged (they still use `segment.lanes`), and the parking lane is painted
like a real road by `WorldRoadMarkingsRenderer.drawParkingLanes()`: a solid line
along the driving lanes plus ticks that divide it into bays. The lines come from
`parkingLaneLines()` (`ts/world/parkingLaneLines.ts`), which the 3D camera uses too; a lane stops where another road
meets the segment, so no bay is painted across a junction. `World.parkingLinesOf()`
caches them per `graphRevision`. This is a separate
path from the manual `ParkingEditor` (which places one `roadWidth/2` square
`Parking` marking on a lane guide and does NOT widen the envelope). The panel's
**Parking (left)** / **Parking (right)** checkboxes stamp the same flags onto
hand-drawn segments.

**Stops / give-ways** are DIRECTIONAL painted markings — the "STOP" / "YIELD"
text must read for the approaching driver. `approachFacingDir()` resolves the
upstream (oncoming-traffic) direction in priority order: (1) the node's
`direction` tag, unless it contradicts a one-way road (a mistake in the data:
13 signs of Karmiel had it); (2) the single one-way approach neighbour (the upstream side);
(3) on a two-way road, face **away from the junction** — the driver approaches
the more-connected node, so the sign faces the neighbour most opposite to the
highest-`degree` one (`degree` = how many way-endpoints reference the node); (4)
`throughAxis` fallback when there is no junction cue (e.g. mid-block), whose sign
is arbitrary. The placement then **negates** this vector so the emitted
`directionVector` holds the canonical travel direction (into the junction),
matching what `Stop`/`Yield` `draw()` expects — a manually placed marking's
`directionVector` is likewise its lane guide's true travel direction, so the
negation makes an OSM-imported sign render identically to a hand-placed one.
Width = half the road.

`osm.ts` emits **one** stop/give-way seed per node (the direction above). Because
a single centred marking can only face one travel direction, the world layer
**expands each seed into one marking per approach lane** via
`expandDirectionalMarking()` (`ts/world/osmDirectionalMarkings.ts`): it finds the
approach segment as the incident road whose **axis is most collinear with the
seed direction** (the road the yielding driver is on — selecting by axis rather
than which endpoint is up/downstream keeps the marking on the approach even
where the road **bends or dead-ends** into the junction), builds that segment's
per-lane guides with `laneGuidesForSegment()`, and keeps the approaching lanes:
**two-way** roads → only the lanes on the driver's **right** of the road centre
(the approaching side under Israel's right-hand traffic); the opposing lanes get
none. **one-way** roads → **all** lanes (every lane flows into the junction).
Every emitted marking keeps the same travel direction as the seed (the seed
already stores the canonical travel direction into the junction), so the
painted text reads for the approaching driver. A degenerate node with no
incident approach segment falls back to the single centred seed. An optional
`STOP_LINE_SETBACK_PX` (default 0) nudges the marking upstream (against travel)
of the junction.

**Traffic lights** are signal heads facing oncoming traffic, so `osm.ts` places
each on its **approach arm, centred on the road, at the stop line** — matching
how a person would place it in the editor. `placeApproachMarking()` resolves the
facing in priority order:

1. **Direction tag** — if the node has `direction` or `traffic_signals:direction`
   (`forward` = controls traffic in way-node order, approaching from the previous
   node; `backward` = the opposite), that authoritatively picks the approach
   neighbour, unless it contradicts a one-way road. (Preferred from a through/interior node when the node is in several
   ways.)
2. **Radial** — otherwise, signals within `SIGNAL_CLUSTER_RADIUS_PX` (400
   world-px ≈ 28 m) form one junction; the arm is the approach-side neighbour
   (reachable by one-way traffic) pointing most **outward** from the cluster
   centroid.
3. **Straight-through** — an isolated signal (no cluster) uses `throughAxis`,
   drawn at the node.

Once an arm is chosen, the light slides **upstream along the centreline**
(`center + roadDir * min(halfWidth, span/2)`) to the stop line — moving along a
real graph edge keeps it centred on the road width; `setAnchor` records ≈zero
lateral so it stays centred through edits. The **stored** `directionVector` is
the canonical travel direction (into the junction) — the negation of the
upstream slide direction; the slide geometry itself is unaffected (`Light.draw`
is a symmetric perpendicular bar, so it renders the same regardless of which
way `directionVector` points). The two tunables are `SIGNAL_CLUSTER_RADIUS_PX`
and the upstream offset (road half-width, capped at half the edge span).

### Road name labels & speed signs

On-road signage placement is computed by the pure module
`ts/world/roadSignage.ts` (no canvas) and rendered by `World.draw()` when the
viewport zoom is ≥ 0.4 (`MIN_SIGNAGE_ZOOM`). Placements are cached by the
world's graph revision and recomputed only when the graph changes.

> **Performance.** The placement math groups/chains segments by shared
> endpoints. All shared-endpoint logic — `buildConnectedComponents` and
> `orderSegmentWalk` (`ts/world/streetWalk.ts`), the speed-zone union-find and
> the per-node limit-change scan (`roadSignage.ts`) — uses **`"x,y"` endpoint
> hash indexes** rather than pairwise `Point.equals`/`Segment.includes` scans,
> so building the signage caches is near-linear. This matters because the caches
> are built inside the draw loop on the first frame after an import; the old
> O(n²) versions took minutes on large OSM maps. Keep it near-linear — do not
> reintroduce all-pairs endpoint comparisons.

**Street-name labels** — connected segments sharing the same display name are
grouped into street polylines; each street gets `max(1, round(length /
STREET_LABEL_SPACING_PX))` labels (spacing = 1000 px) evenly spaced along its
full arc length, rotated to align with the road and normalized so text is never
upside down. A semi-transparent black background improves readability over
asphalt. A label landing within 100 px (`LABEL_SIGN_AVOID_RADIUS_PX`) of a
speed sign is shifted ±150 px along the street, or skipped if both retries
still collide. The display name is chosen by the **signage display-language
preference** (`ts/world/signageLanguage.ts`, values `native | en | he | ar |
ru`, default `native`, persisted to `localStorage` under `sim:signageLanguage`).
The resolver prefers the segment's name in the chosen language, then falls back
to `name` → `nameEn` → `nameHe` → `nameAr` → `nameRu`; segments are grouped by
the RESOLVED name so a street with mixed tags still groups correctly. The
language is selected from the **Labels** dropdown in the world-editor panel and
is folded into the street-label signage cache key
(`worldSignageRenderer.ts` `#getSignage`) so changing it invalidates the cache
and re-renders the labels.

**Speed-limit signs** — drawn only where the limit changes: at each graph node
whose incident segments have differing `maxSpeed` values (`undefined` counts as
a distinct value), one sign per affected segment, offset 60 px
(`SPEED_SIGN_NODE_OFFSET_PX`) into the segment from the node. A connected zone
of equal-`maxSpeed` segments that never meets a different limit gets one
fallback sign at the midpoint of its longest segment. Signs render as a
red-ringed white circle with the limit number. When `maxspeed` is absent but
`maxspeed:type` is present, the importer infers `maxSpeed` from a
`MAXSPEED_TYPE_DEFAULTS` lookup table (e.g. `IL:trunk` → 90, `IL:urban` → 50).

**Road shield signs** — segments with a `ref` tag (e.g. "A1", "20") are grouped
by `ref` value into connected walks; each walk gets shield badges spaced
~2000 px apart (`ROAD_SHIELD_SPACING_PX`), placed at walk midpoints. Shield
background color depends on `highwayType`: motorway/trunk and their `_link`
variants get a blue background with white text; primary/secondary and their
`_link` variants get a white background with black text and black border;
others default to white background with black text. Computed by
`computeRoadShieldPlacements()` in `roadSignage.ts`, cached in
the signage renderer's `#shieldCache`, keyed by the graph revision.

**Exit destination signs** — `_link` highway types (`motorway_link`,
`trunk_link`, etc.) with a `destination` tag render as green gantry-style
signs with white text, placed at the endpoint of the link segment that
connects to the higher-tier road. If `destinationRef` exists, it renders as a
smaller badge on the left side. Multiple destinations (semicolon-separated)
stack vertically. Computed by `computeExitSignPlacements()` in
`roadSignage.ts`, cached in the signage renderer's `#exitSignCache`, keyed by
the graph revision.

### Serialization

All metadata fields are optional. They are defined once, in
`SEGMENT_METADATA_KINDS` (`ts/math/primitives/segment.ts`), and that list
drives the constructor copy, `Segment.toJSON()` (a set field is written, an
unset one is not), `Graph.load()` (restored after reconstructing the segment
endpoints) and `Graph.hash()` (every field is folded). In the editor a
metadata change therefore changes the hash, which triggers road regeneration
and — through `world.syncGraphRevision()` — invalidates the cached signage,
shield, and exit-sign placements. Legacy worlds without metadata load
and render with the original 2-lane defaults.

---

## Drawing Order (Painter's Algorithm)

The world draws in this order to ensure proper visual layering:

```
1. Road envelopes (highway-type-colored fill) — flat road surface
   → Tier-sorted by road class (hand-drawn/unknown first, motorway last)
   → Higher-class roads paint on top at overlaps
2. Bridge shadow (all bridge=yes envelope polygons offset [4,6]px, filled once as a single path at rgba(0,0,0,0.3) — combining sub-paths in one fill keeps overlaps at connected bridge ends a uniform 30% instead of darkening into a circle)
3. Road borders (white lines) — road edges
4. Lane markings:
   a. Solid center line (for hard-separated two-way segments)
   b. Dashed center line (for regular two-way segments)
   c. Multi-lane dividers (for 3+ lane roads — N-1 dividers, dashed same-direction, solid/dashed center)
   → Skipped entirely when segment.laneMarkings === false
5. One-way arrows (shaft + filled head, chain-aware placement, ~200px spacing)
6. Bridge deck details (for bridge=yes segments):
   a. Concrete surface overlay — subtle light-gray tint (rgba(210,210,200,0.15)), painted once as a single combined path across all bridge envelopes so overlapping rounded end-caps at connected joints don't stack into brighter/darker circles
   b. Parapet railings — thick gray lines inset from road edges (#888, 6px wide)
   c. Guardrail posts — small perpendicular tick marks every ~35px along both sides
   d. Expansion joints — thin dark lines (rgba(0,0,0,0.12), 1.5px) spanning the full road width every ~120px
7. Road name labels (street-polyline placement, rendered at zoom ≥ 0.4, rotated to road direction, upright-normalized)
   → Falls back to nameEn when name has non-Latin characters
7. Speed limit signs (at limit-change nodes + isolated-zone fallback, zoom ≥ 0.4)
8. Road shield signs (ref-based badges, zoom ≥ 0.4, colored by highwayType)
9. Exit destination signs (green gantry signs on _link roads with destination tag, zoom ≥ 0.4)
10. Markings (traffic lights, stop signs, crossings)
11. Buildings (3D perspective via getFake3dPoint)
    → Sorted by distance to viewPoint (far first)
12. Trees (3D perspective via getFake3dPoint)
    → Sorted by distance to viewPoint (far first)
```

Road envelope fill color varies by `highwayType` (motorway=#888, primary=#B5774A,
secondary=#B0A060, tertiary=#CCC, residential/service=default #BBB). Multi-lane
dividers are drawn as parallel lines offset from the segment centerline at each
lane boundary; the center-most divider follows the same solid/dashed convention
as single-lane roads, while same-direction dividers use a thinner dashed style.
One-way roads with 2+ lanes also draw a dashed center divider. Speed limit signs
(red-ringed circles with the number) are drawn only where the limit changes —
at graph nodes whose incident segments have differing `maxSpeed` values, one
sign per affected segment offset 60 px into it from the node — plus one
fallback sign per isolated uniform-limit zone (see
[Road name labels & speed signs](#road-name-labels--speed-signs)).

Buildings and trees are sorted by distance to the viewport center so that closer objects are drawn on top of farther ones (correct depth ordering in the top-down pseudo-3D view).

---

## Traffic Lights (`ts/world/traffic/`)

All pages switch lights by one set of rules. No DOM in here:

| File                     | Holds                                                                                                      |
| ------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `roadNetwork.ts`         | `compileRoadNetwork(graph)`: the drawn roads as directed links between junctions                           |
| `signalPlan.ts`          | `compileSignals(network, lights)`: the road and the junction of every light. `Signals`: the running lights |
| `trafficLights.ts`       | `TrafficLights`: the lights of a `World` (`world.trafficLights`)                                           |
| `turnMisplacedLights.ts` | The upgrade step for old imports (see "Import errors" below)                                               |

### Which road, which junction

- A light stops the road below it that runs its way (`directionVector`, at most 40° off). It may hang above any lane: an import puts it on the centreline of the road, the editor on the centre of a lane.
- Lights within 45 m of each other are one junction. Roads that meet head-on share a phase, the others wait. So two directions that cross never have green together.
- A light with no road that runs its way stays `'off'`.
- A road without a junction can have a light too (a pedestrian crossing).

### Phases

Green, 3 s of yellow, 2 s of red for everybody, then the next phase. A light that stands alone shares its place with pedestrians: 12 s of red in every round.

| Who switches                                | Green                                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------- |
| `World.update()` (every page but Rush Hour) | 15 s for each phase in turn: the world does not know where the cars wait              |
| Rush Hour (`FlowEngine`)                    | 7 to 40 s, as long as cars keep coming; a road where nobody waits gets no turn at all |

### `TrafficLights`

- `step()` is one simulation step. Only `World.update()` calls it, once per step, never a draw. Lights are `'off'` until the first step.
- `sync(graphRevision)` finds roads and junctions again when the graph revision, or the place or direction of a light, changed; otherwise it only compares. `World.draw()` calls it, so a light that was just placed or a road that was just edited counts from the next step. The lights then start their round again.
- `overrideAll(state)` / `releaseAll()` are the green wave (key `G`) of the traffic and training simulators.

### Import errors

A single signal of an import, with no other one near it, used to get a direction at random, so on a one-way road it could face against the traffic. The importer now turns it with the traffic (`withTraffic` in `osmMarkingPlacement.ts`), and `turnMisplacedLights` turns those in saved worlds (step 4 of `WORLD_MIGRATIONS`). It touches lights only: no "stop" or "give way" sign.

### Manual Override

`light.override(state)` holds a light in a state, `light.releaseOverride()` gives it back; `step()` skips a light that is held, and the others go on.

In the **World Editor**, left-clicking a placed light when the Light editor is active:

1. First click pauses automatic cycling and sets the light to 'off'
2. Subsequent clicks cycle: off → green → yellow → red → release (back to regular cycling)

A cyan "M" badge is drawn above overridden lights.

In the **Live Traffic Jam** page and **Training Simulator** (world mode), pressing `G` toggles a global green wave — all lights are forced green on the first press, and `releaseAllOverrides()` restores normal cycling on the second press. The 'G' shortcut is shown in the shortcuts toolbar on both pages.

Override state is **ephemeral** and not saved with the world file. See [Simulators → Traffic Control Override](Simulators.md) for the simulator hotkey.

**Timing:**

- Green: 2 seconds (120 frames)
- Yellow: 1 second (60 frames)
- Full cycle: `N_lights × 3 seconds`

---

## Markings System (`ts/world/markings/`)

### Base Class

```typescript
type MarkingType =
  | 'marking'
  | 'crossing'
  | 'parking'
  | 'light'
  | 'start'
  | 'stop'
  | 'yield'
  | 'target';

class Marking {
  center: Point; // Position on road (snapped to lane guide)
  directionVector: Point; // Facing direction (derived from guide segment)
  width: number; // Cross-road extent
  height: number; // Along-road extent
  support: Segment; // Central axis segment
  polygon: Polygon; // Collision/interaction area
  type: MarkingType;
  anchor?: MarkingAnchor; // Graph-relative anchor (see below)

  setAnchor(graph): void; // Capture a graph-relative anchor from current center
  reanchor(graph): void; // Recompute center/direction from the anchor
  static load(info: any): Marking; // Factory: dispatches to correct subclass
  draw(ctx): void;
}
```

#### Graph-relative anchoring

Markings used to be stored purely as absolute positions, so editing or
regenerating the road network left them stranded in place. Each marking now
keeps an optional `anchor` describing its position **relative to a graph
segment**:

```typescript
interface MarkingAnchor {
  p1: Point; // Anchor segment endpoints (to re-find the segment)
  p2: Point;
  offset: number; // 0..1 position along the segment
  lateral: number; // Signed perpendicular distance from the segment
  flipped?: boolean; // Marking faces OPPOSITE to the segment's p1→p2 direction
}
```

On regeneration, `World.generate` calls `marking.reanchor(graph)` for every
marking. `reanchor` re-finds the anchor segment (by matching endpoints, falling
back to the nearest segment) and recomputes `center` / `directionVector`, then
rebuilds the marking geometry via a protected `rebuildGeometry()` hook
(subclasses override it to refresh cached borders, e.g. `Stop.border`). The
direction is restored as `±seg.directionVector()` according to the anchor's
`flipped` flag (recorded by `setAnchor` from the authored `directionVector`), so
the marking's authored orientation survives reanchoring — without `flipped`,
`reanchor` would force **every** marking to face `p1→p2`, discarding intentional
flips such as the per-lane OSM stop/yield facing. If no matching segment exists,
the marking keeps its last absolute position. Old saved worlds without an
`anchor` still load and gain one the first time they are placed near a segment
(legacy anchors without `flipped` default to facing `p1→p2`).

### Marking Types

| Type     | File          | Description                              | Visual                           |
| -------- | ------------- | ---------------------------------------- | -------------------------------- |
| Start    | `start.ts`    | Car spawn point with direction           | Blue car icon + direction arrow  |
| Stop     | `stop.ts`     | Stop line (car must stop)                | Red border + "STOP" text         |
| Yield    | `yield.ts`    | Yield sign marking                       | Inverted red/white triangle      |
| Crossing | `crossing.ts` | Pedestrian crosswalk                     | White zebra stripes              |
| Light    | `light.ts`    | Traffic light (state managed externally) | Red/yellow/green stacked circles |
| Parking  | `parking.ts`  | Parking spot                             | "P" letter marking               |
| Target   | `target.ts`   | Race destination / navigation goal       | Concentric target circles        |

### Light Marking

```typescript
type LightState = 'off' | 'green' | 'yellow' | 'red';

class Light extends Marking {
  state: LightState; // Switched by TrafficLights
  border: Segment; // Stop line for cars approaching

  // Override API
  get overridden(): boolean; // True when manually overridden
  override(state: LightState): void; // Set state and pause automatic cycling
  releaseOverride(): void; // Resume automatic cycling

  draw(ctx): void; // Draws colored circles based on current state
}
```

The `state` property is normally updated by `TrafficLights.step()` once per simulation step (via `World.update()`), cycling through green → yellow → red. When a light is **overridden**, automatic cycling pauses and the light keeps its manually set state. A cyan "M" badge is drawn above overridden lights. Override state is ephemeral — it is not saved with the world.

**In the World Editor**, left-clicking a placed light cycles through states via `light.override()` / `releaseOverride()`:

1. First click (not overridden) → pauses automatic cycling, sets state to 'off'
2. Next clicks → cycles through off → green → yellow → red
3. After 'red' → releases override, light resumes normal automatic cycling

Right-clicking removes the light as with other markings.

AI cars with `sensor.stateAware: true` additionally perceive `Light` markings through their sensor rays — a `TrafficControlGrid` (see [Simulators](Simulators.md#traffic-control-grid-tssimulatortrafficcontrolutilsts--tsmathtrafficcontrolgridts)) indexes light polygons and feeds each ray the live state (green/off=0, yellow=0.5, red=1) when the light sits in front of the road-border hit. A car sees only the lights that face it, not those of the oncoming or the crossing road. Lights update in `World.update()`, before the cars, so perception reads the current step's state.

### Marking Serialization

`Marking.load(info)` is a factory method that dispatches based on `info.type`:

```typescript
static load(info: any): Marking {
  switch (info.type) {
    case 'start': return new Start(center, dir, width, height);
    case 'stop': return new Stop(center, dir, width, height);
    case 'light': return new Light(center, dir, width, height);
    case 'crossing': return new Crossing(center, dir, width, height);
    case 'target': return new Target(center, dir, width, height);
    case 'parking': return new Parking(center, dir, width, height);
    case 'yield': return new Yield(center, dir, width, height);
    default: return new Marking(center, dir, width, height);
  }
}
```

---

## Editor System (`ts/world/page/` host + `ts/world/editors/` tools)

The world editor is split across two layers:

- **Page host — `ts/world/page/worldEditorPage.ts`** (class `WorldEditor`,
  Layer 4). The only world-editor module that constructs the concrete
  `Viewport`, `MiniMap`, and `KeyboardManager`, wires the toolbars/panel custom
  elements, and reads/writes the store.
- **Editor tools — `ts/world/editors/**`** (Layer 2). `GraphEditor`,
`CorridorEditor`, `InspectEditor`, the `MarkingEditor`family, and`WorldEditorOsmImporter`never import`viewport/`, `mini-map/`, `store/`,
`ui/`, or the concrete `KeyboardManager`. They depend on small structural
  **ports** instead, which the page host satisfies:

| Port                                                        | Defined in                                 | Satisfied by                                      |
| ----------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------- |
| `EditorViewport` (`canvas`, `zoom`, `offset`, `getMouse()`) | `ts/world/types.ts`                        | `Viewport`                                        |
| `KeyboardBindingManager` (`pushBindings`, `popBindings`)    | `ts/input/types.ts`                        | `KeyboardManager`                                 |
| `WorldEditorPersistence`                                    | `ts/world/types.ts`                        | `StoreWorldEditorPersistence` (`ts/world/page/`)  |
| `OsmImportLayersView`, `OsmImportProgressView`              | `ts/world/editors/worldEditorOsmImport.ts` | `<world-layers-toolbar>`, `<generation-progress>` |

`BrushState` and `SegmentMetadata` (the road-panel ↔ editor data shapes) also
live in `ts/world/types.ts`; `<world-editor-panel>` re-exports them.

The boundary is enforced by an ESLint `no-restricted-imports` block for
`ts/world/editors/**/*.ts` in `eslint.config.mjs` — if a tool needs something
from a higher layer, add a port rather than an import.

**Persistence port.** `WorldEditor` takes an optional third constructor
argument, `persistence: WorldEditorPersistence` (default
`new StoreWorldEditorPersistence()`). The port covers everything the editor
stores: `getEditorWorld()` / `getActiveWorld()` / `selectEditorWorld()` /
`setEditorWorld(world)` (localStorage key `editorWorld` + the store's active
world selection) and `loadLayerVisibility()` / `saveLayerVisibility()`
(`editor:worldLayers`). Tests inject an in-memory fake instead of mocking
`localStorage` (`tests/unit/world/page/`).

### World Editor (Page Host — `ts/world/page/worldEditorPage.ts`)

```typescript
class WorldEditor {
  viewport: Viewport;
  graphEditor: GraphEditor;
  markingEditors: Map<string, MarkingEditor>;
  worldGenerationCheckbox: HTMLInputElement;

  enable(editorType: string): void; // Activate a specific editor
  disable(): void; // Deactivate current editor
  save(): void; // Save world to file
  load(worldInfo: any): void; // Load world from file
  onGraphChange(): void; // Triggers world.generate()
}
```

Manages which editor is active at a time, triggers world regeneration when the graph changes, and handles save/load operations.

The viewport wheel-mode toggle and the World file actions (load / OSM import) are hosted by the shared `<world-setup>`: the editor calls `showWorldEditorActions()` to reveal "Import from OpenStreetMap" (in the world picker) and the Storage group ("Save world" / "Clear"), `hideGroups(...)` to hide the simulator-only groups, and `setViewportModeListener(...)` to drive `setViewportMode()`.

### Graph Editor (`graphEditor.ts`)

The primary tool for designing the road network.

**Mouse interactions:**

| Action                | Input                     | Effect                             |
| --------------------- | ------------------------- | ---------------------------------- |
| Create new point      | Left-click on empty space | Adds point to graph                |
| Select existing point | Left-click on point       | Sets as "selected"                 |
| Create segment        | Right-click on 2nd point  | Connects selected → hovered        |
| Move point            | Drag selected point       | Relocates point (segments follow)  |
| Deselect              | Right-click on empty      | Clears selection                   |
| Delete point          | Left-click on selected    | Removes point + connected segments |

**Keyboard shortcuts:**

| Key        | Action                                                    |
| ---------- | --------------------------------------------------------- |
| `G`        | Switch to the **Graph** editor (draw roads)               |
| `I`        | Switch to the **Inspect** tool (view/edit metadata)       |
| `S`        | Start the path at the road point nearest to the pointer   |
| `E`        | End the path at the road point nearest to the pointer     |
| `C`        | Clear computed shortest path (also clears start/end)      |
| `O` (hold) | Enable **one-way** mode; next segment is directed         |
| `H` (hold) | Enable **hard-separation** mode; next segment is split    |
| `T` (hold) | Enable **tunnel** (open-ended) mode for the next corridor |

The `G` / `I` editor-switch keys are always-active root bindings registered by
`WorldEditor`; the rest are pushed by the active editor.

`O` and `H` are also the switches **One-way** and **Hard separation** of the
panel, which show the key beside the name while Draw is active (not on phones), and `T` (open tunnel) has only its row in the Keys menu.
They are on while the key is held; the switch or the row in the Keys menu **latches** them
(effective state = latched OR key-held) until it is pressed again or the next tool.

**Touch interactions:**

A drawing tool is always active in the editor, so the viewport runs in
`two-finger-only` mode (`WorldEditor` calls `viewport.setTouchPanMode('two-finger-only')`):
single-finger touches reach the editor, two-finger gestures pan/zoom the map.

| Action               | Touch input                           |
| -------------------- | ------------------------------------- |
| Place / select point | Single tap                            |
| Move point           | Single-finger drag                    |
| Delete / deselect    | Long-press (500 ms) or two-finger tap |
| Pan map              | Two-finger drag                       |
| Zoom map             | Pinch                                 |

The touch mapping reuses each editor's existing mouse handlers via a shared
`createEditorGestures` helper (`ts/world/editors/editorPointerInput.ts`): a tap
synthesizes a left `mousedown`, a single-finger drag synthesizes a `mousemove`
at the (buffer-scaled) drag point, and a long-press/two-finger tap synthesizes a
right `mousedown`. Because the gesture point is already mapped to canvas-buffer
coordinates by `PointerGestures`, the synthesized event carries those scaled
coordinates rather than the raw event's `offsetX/offsetY`. `MarkingEditor`
exposes a `handleTouchPrimary()` hook so `LightEditor` can intercept taps on
existing lights (cycle override) before a new light is placed.

**Visual feedback:**

- Hovered point: highlighted with larger radius + outline
- Selected point: distinct color (yellow)
- Intent segment: when a point is selected, dragging/hovering to draw a new segment displays a floating measurement badge showing the segment's length in meters and its angle in degrees
- Shortest path: drawn in red overlay
- One-way segments: drawn with chain-placed directional arrows (shaft + head, see [Step 4: One-Way Arrows](#step-4-one-way-arrows))
- Hard-separated segments: drawn with a solid white center line

### Corridor Editor (`corridorEditor.ts`)

Authors `Corridor` world objects. Left-click a first graph point to set the
corridor start, then a second point to build a corridor along the shortest path
between them and add it to `world.corridors`. Multiple corridors can be added.
Hold or latch `T` (tunnel) to build the next corridor with **open ends**.
Right-click removes the corridor nearest the cursor (or cancels an in-progress
pick). Corridors are saved with the world and drawn via `Corridor.draw` for a
consistent style everywhere.

### Marking Editor (Base Class)

```typescript
class MarkingEditor {
  world: World;
  canvas: HTMLCanvasElement;
  viewport: Viewport;
  markings: Marking[]; // Reference to world.markings
  intent: Marking | null; // Preview of marking to place

  enable(): void; // Start listening to mouse events
  disable(): void; // Stop listening
  createMarking(center, directionVector): Marking; // Override in subclass
}
```

**Workflow:**

1. Mouse moves over road → snap to nearest lane guide segment
2. Calculate center point and direction vector from segment orientation
3. Show preview marking (`intent`) at cursor position (semi-transparent)
4. Left-click → add marking to world permanently
5. Right-click on existing marking → remove it

### Specialized Editors

Each extends `MarkingEditor` and overrides `createMarking()`:

| Editor         | File                | Creates        |
| -------------- | ------------------- | -------------- |
| StopEditor     | `stopEditor.ts`     | Stop markings  |
| StartEditor    | `startEditor.ts`    | Start markings |
| LightEditor    | `lightEditor.ts`    | Traffic lights |
| CrossingEditor | `crossingEditor.ts` | Crosswalks     |
| TargetEditor   | `targetEditor.ts`   | Target markers |
| ParkingEditor  | `parkingEditor.ts`  | Parking spots  |
| YieldEditor    | `yieldEditor.ts`    | Yield signs    |

---

## Environmental Items (`ts/world/items/`)

### Building (`building.ts`)

```typescript
class Building {
  base: Polygon; // 2D footprint polygon
  height: number; // Vertical extent (default: 200)

  draw(ctx, options: BuildingDrawOptions): void;
}

interface BuildingDrawOptions {
  viewPoint: Point; // Camera position for 3D perspective
}
```

**3D Rendering in Top-Down View:**

1. Calculate top face by projecting base points upward using `getFake3dPoint()`
   - Each base corner → offset point based on distance/angle to viewPoint
2. Create 4 side polygons (connecting base edges to corresponding top edges)
3. Sort sides by average distance to viewPoint (far → near)
4. Draw: furthest sides first, then roof
5. Apply shading: sides darker based on angle, roof slightly lighter

**Visual style**: White/light gray walls with subtle shading for depth perception.

### Tree (`tree.ts`)

```typescript
class Tree {
  center: Point; // Base position (world coordinates)
  size: number; // Canopy radius
  height: number; // Total height (default: 200)
  base: Point[]; // Simple collision polygon (circle approximation)

  draw(ctx, options: TreeDrawOptions): void;
}

interface TreeDrawOptions {
  viewPoint: Point; // Camera position for 3D perspective
}
```

**Multi-level rendering:**

Trees are drawn as layered circles with perspective offset:

```
1. Generate multiple "levels" (3-4 stacked circles)
2. Each level:
   - Slightly smaller radius (tapers toward top)
   - Offset from center based on viewPoint direction (parallax)
   - Higher levels offset more (perspective effect)
3. Add noise to circle edges for organic appearance
4. Color: varying green shades per level (darker at bottom)
```

---

## World Serialization

### Save Format (`.world` files)

> The current on-disk format is the **v2 lean format** (decoration block + tree
> prototypes — see [Save & Load](SaveLoad.md) for full details). The inline
> shape shown below is the legacy/v1 representation that `World.load()` still
> accepts and that `World.toJSON()` can produce for programmatic use.

```javascript
const world = World.load({"graph":{"points":[{"x":100,"y":200},...],
"segments":[{"p1":{"x":100,"y":200},"p2":{"x":300,"y":400},"oneWay":false},...]},
"roadWidth":100,"roadRoundness":10,"buildingWidth":150,"buildingMinLength":150,
"spacing":50,"treeSize":160,"envelopes":[...],"roadBorders":[...],
"buildings":[...],"trees":[...],"laneGuides":[...],"markings":[...],
"zoom":1.5,"offset":{"x":-200,"y":-150}});
```

### Loading

`World.load(info)` reconstructs the full world:

1. Create Graph from points + segments
2. Create World with graph + config parameters
3. Recreate markings via `Marking.load()` factory
4. Call `world.generate()` to rebuild envelopes, borders, buildings, trees
5. Restore viewport state (zoom, offset)
6. Initialize TrafficLights

### WorldLoader Integration

The `WorldLoader` utility handles file parsing:

- Extracts JSON between first `(` and last `)` in the file content
- Falls back to parsing the entire content as JSON
- Passes parsed object to callback

---

## World Editor HTML (`html/world.html`)

The map fills the window beside the side panel; everything else floats over it:

- **Shared `<world-setup>`** (`ts/ui/organisms/worldSetup.ts`): the top row with
  the world picker, "Save world" and "Clear", and the tool rail with **Layers**,
  **Keys** and **Settings** (mouse or touchpad scrolling). The first row of the
  world picker is "Import from OpenStreetMap". `showWorldEditorActions()` reveals
  the editor-only buttons, and `hideGroups(...)` hides the simulator-only groups
  (car, borders, tracking, debug), which also removes their rail buttons.
- **Shared `<shortcuts-toolbar>`** (the Keys menu of the rail, from `ts/ui/molecules/`): visualizes the
  editor-switch keys (`G` → Graph editor, `I` → Inspect tool), the
  `Ctrl` zoom modifier and the keys of every tool: `S` / `E` / `C` / `O` / `H` of Draw,
  `T` of Corridor, `Esc` of Inspect. Those of a tool that is not active are greyed out
  and do nothing. A click on the row of `O`, `H` or `T` latches it.
- **`<world-editor-panel>`** (the 320 px side panel, from `ts/ui/organisms/worldEditorPanel.ts`),
  with two tabs. **Road**: the road type, then the properties (lanes, max speed
  with a clear button that means "no limit", one-way, hard separation, bridge,
  lane markings, parking on the left / right). **Names**: name, road number
  (`ref`), the localized names (`name:en` / `name:he` / `name:ar` / `name:ru`)
  and "Names on the map", the signage language. Every section is open at first
  and a click on its header closes it.
  Selecting a road type sets sensible defaults (Motorway → 4 lanes, one-way)
  that the user can override. The panel emits a **brush state** consumed by
  `GraphEditor.setBrushState()`, so hand-drawn segments carry the chosen
  metadata. With Inspect, the same fields show and edit the selected segment
  through the `SegmentMetadata` flow. The signage language is global, not part
  of a segment: it calls `setSignageLanguage()` and is stored in
  `sim:signageLanguage`; nothing else in the panel is remembered.
- **Modes of a tool** (`O` / `H` / `T`): the hidden indicators of the panel
  (`#wepPathToolsSection`) stay in the DOM; key, Keys menu and the panel's switch
  show one state. While drawing, the panel's One-way and Hard separation switches
  set the mode of the tool. While inspecting they edit the segment. Changing the
  tool switches its latched modes off.
- **`<editor-toolbar>`** (at the bottom, from `ts/ui/molecules/editorToolbar.ts`): the
  tools with their names — **Draw** (`graph`), **Inspect** (`inspect`), then
  **Marking**, **Start**, **Target**, **Stop**, **Crossing**, **Yield**,
  **Parking**, **Light** and **Corridor** — and on top a line that says what
  the pointer does with the active tool (`EDITOR_HINTS`; `showHint(text)`
  replaces it for a while). In a window of 1270 px or less the names are hidden. The
  **Graph** and **Inspect** modes also have
  keyboard shortcuts (`G` / `I`); switching via shortcut updates the active
  button through `EditorToolbarElement.highlightMode()` (which does not re-fire
  the mode-change listener). **Inspect** mode (`EditorType 'inspect'`) lets
  you click an existing segment to view and edit its metadata in the panel; the
  selected segment is drawn with a soft halo, a dark casing, a bright yellow
  core line, and endpoint dots for high visibility. `InspectEditor.display()`
  forces `globalAlpha = 1` (inside a `save`/`restore`) so the selection is fully
  opaque — the world editor otherwise draws all editors at a reduced alpha
  (0.5 graph / 0.2 other modes) intended for translucent marking-placement
  previews. Active
  state is driven by CSS `.active` class instead of inline style mutations in
  `WorldEditor`.

`ts/world/entry.ts` sizes the canvases: the map is the window minus the panel (on
a phone the window above `<phone-nav>`), the mini-map 180 × 180
(`EDITOR_MINI_MAP_SIZE`) at the bottom left. A canvas has the same CSS size as
its bitmap, or clicks would miss.

On a phone (up to 899 px, see [Simulators.md](Simulators.md#phone)) the editor
has two tools, Draw and Inspect, as buttons of the bottom navigation, with Save
and Road, which opens the panel as a sheet. A window made as narrow as that with
another tool active goes back to Draw. The mini-map is not shown.

The OSM text-area panel (`#osmPanel`) stays in `world.html`; only its open button
moved into the shared toolbar. The landing page can also open it directly via the
`html/world.html?import=osm` deep link (see [OSM Import](#osm-import--lane-metadata)).

---

## Reference notes

Detailed notes that used to live in `AGENTS.md`. `AGENTS.md` keeps the rule each one supports as one line; the reasoning, the names and the history are here.

### World editor page host vs. editor tools

`ts/world/page/worldEditorPage.ts` (class `WorldEditor`) is the Layer-4 page host — the ONLY world-editor module allowed to construct `Viewport`, `MiniMap`, `KeyboardManager`, UI elements, and to touch the store. The tools in `ts/world/editors/**` are Layer 2 and depend only on structural ports: `EditorViewport` and `WorldEditorPersistence` (in `ts/world/types.ts`, alongside `BrushState`/`SegmentMetadata`), `KeyboardBindingManager` (`ts/input/types.ts`, next to `ShortcutBinding`), and `OsmImportLayersView`/`OsmImportProgressView` (`worldEditorOsmImport.ts`). Persistence goes through `StoreWorldEditorPersistence` (`ts/world/page/storeWorldEditorPersistence.ts`, keys `editorWorld` / `editor:worldLayers`), injectable via the `WorldEditor` constructor's 3rd argument for tests. An ESLint `no-restricted-imports` block for `ts/world/editors/**/*.ts` (in `eslint.config.mjs`) forbids importing `viewport/`, `mini-map/`, `store/`, `ui/`, `input/keyboardManager.js`, and `input/viewShortcuts.js` — add a port instead of weakening the guard.

### Traffic control override

`Light` has `#overridden` flag + `override(state)`/`releaseOverride()` methods. `TrafficLights.step()` skips overridden lights (pauses automatic cycling). Left-click a placed light in the world editor: first click pauses cycling (state='off'), then cycles off→green→yellow→red→release (back to regular cycling). Press `G` in the traffic simulator or training simulator (world mode) to force all lights green / restore normal cycling. Override state is ephemeral (not persisted). `LightEditor` uses `stopImmediatePropagation()` on mousedown to intercept clicks on existing lights before the base `MarkingEditor` places a new one.

### World editor road panel & inspect mode

`<world-editor-panel>` (`ts/ui/organisms/worldEditorPanel.ts`, the side panel, CSS `styles/organisms/_world-editor-panel.css`) is the organism that owns road-drawing metadata. It exposes a **brush state** (`highwayType`, `lanes`, `oneWay`, `separated`, `name`, `nameEn`, `nameHe`, `nameAr`, `nameRu`, `maxSpeed`, `ref`, `bridge`, `laneMarkings`) that `GraphEditor.setBrushState()` consumes to stamp metadata onto hand-drawn `Segment`s (5th constructor arg). The Properties section has a collapsible **Localized names** sub-block with `name:en`/`name:he`/`name:ar`/`name:ru` text inputs (wired into `BrushState`/`SegmentMetadata` like the existing `name` field). The Road Type section also holds a global **Labels** display-language dropdown (Native / EN / HE / AR / RU) that calls `setSignageLanguage()` and fires `setSignageLanguageChangeListener()` (wired by `WorldEditor` to a redraw) — this is NOT routed through the brush/metadata flow. Road-type selection auto-sets defaults via `applyRoadTypeDefaults()` (extracted with `defaultLaneCount`/`getRoadFillColor`/`ROAD_TYPES` into the pure-data module `ts/math/roadTypes.ts`). The `O`/`H`/`T` toggles moved from `<shortcuts-toolbar>` into the panel's Path Tools section: their `ShortcutBinding`s carry `hidden: true` so `KeyboardManager` still routes/toggles them but `#rebuild()` filters them out of `setShortcuts()`. `EditorType 'inspect'` (`ts/world/editors/inspectEditor.ts`) lets the user click an existing segment to view/edit its metadata (including localized names) in the panel. In `editor-toolbar`, Inspect 🔍 sits next to Graph 🌐 (own group + separator); the generic Marking 🔲 editor lives with the other marking editors. Panel state is session-only (no persistence) except the signage language (persisted to `localStorage` under `sim:signageLanguage`). The panel wraps its content in `.wep-panel` (class-scoped CSS, `text-align: left`, overriding the global `label { justify-content: center }` base rule).

### Auto-regen items toggle

The ♻️ button in `<world-layers-toolbar>` is a toggle, not a momentary action. When ON (`.active`), buildings/trees regenerate automatically on every graph change (synchronously in the draw loop, only when the graph hash changes). When OFF, graph edits trigger the orange `.stale` pulse animation. `setStale(true)` is suppressed when auto-regen is ON; `setStale(false)` always works so that toggling ON mid-edit clears the stale indicator. The state is `#autoRegen: boolean` in both `WorldLayersToolbarElement` and `WorldEditor`, stored as an editor-only runtime preference (not persisted).

### Frame rectangle in the editor

`WorldEditor.draw()` computes `viewport.getVisibleBounds()` once and passes it
to `world.draw` and to the active tool's `display(visible)`. The graph tool
skips the segments and points outside the rectangle (plus 30 px, so a point on
the edge keeps its full dot); a tool that ignores the argument draws
everything, as before. The editor still hashes the graph once per frame
(`world.syncGraphRevision()`), which is also what tells the world's static
index that a dragged point moved its segments.
