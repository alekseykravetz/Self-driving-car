# Performance

How the simulator stays responsive on a city-sized imported map (the bundled
`Ashkelon_city.world`: about 20,000 road segments, 83,000 road borders, 10,000
buildings and 5,000 trees), and the rules that keep it that way.

## The rules

1. **Nothing that runs every frame scans the world.** Drawing and the 3D camera
   ask the world's static index for what is near (`world.queryVisible(kind,
rect)`, `world.queryNear(kind, x, y, radius)`).
2. **One visible rectangle per frame.** A host calls
   `viewport.getVisibleBounds()` once and culls the world, the cars, the
   heatmap and the editor overlays with that one rectangle.
3. **Graph-derived caches are keyed by `World.graphRevision`.** No
   `Graph.hash()` in a draw.
4. **Per-import routines are near-linear.** No pairwise `Point.equals` /
   `Segment.includes` scan over all segments; use an endpoint map or a grid.
5. **Long work is time-sliced** (`runChunkedGenerator`) behind the
   `<generation-progress>` overlay.

`tests/unit/benchmark/complexity.test.ts` guards rules 1 and 4 by counting
operations on a road grid and on one four times its size.

## Static-geometry index

`ts/math/cellIndex.ts` — `CellIndex` — is the one uniform-grid core: cells
hold the ids of the items whose box touches them, and a query returns each id
once, in cell-visit order. Four structures sit on it:

| Structure            | File                               | Holds                                       | Used by                                |
| -------------------- | ---------------------------------- | ------------------------------------------- | -------------------------------------- |
| `SpatialHashGrid`    | `ts/math/spatialGrid.ts`           | collision border segments (150 px cells)    | each simulator, once per car per frame |
| `TrafficControlGrid` | `ts/math/trafficControlGrid.ts`    | light polygons with a live state accessor   | state-aware sensors                    |
| `OwnerGrid`          | `ts/world/generation/ownerGrid.ts` | polygon / tree ids during generation        | tree placement, `unionGen`, buildings  |
| `StaticIndex<T>`     | `ts/math/staticIndex.ts`           | a fixed list with one box per item (400 px) | `World.draw`, the renderers, `Camera`  |

`StaticIndex.queryRect(minX, minY, maxX, maxY)` returns the items whose box
overlaps the rectangle — **exactly** the items `items.filter(boxOverlaps)`
would return, **in the original order**. Draw order is load-bearing here
(tier-sorted asphalt, painter's order), so a linear scan can be replaced by a
query without changing a pixel. A rectangle that spans more cells than there
are items (zoomed far out) is answered by testing every box.

`World` owns one `StaticIndex` per kind of static geometry:

| Kind          | Source                 | Box                                    |
| ------------- | ---------------------- | -------------------------------------- |
| `roadBorders` | `world.roadBorders`    | the segment                            |
| `envelopes`   | `world.envelopes`      | the polygon and the skeleton segment   |
| `segments`    | `world.graph.segments` | the segment                            |
| `buildings`   | `world.buildings`      | centroid ± `boundingRadius`            |
| `trees`       | `world.trees`          | the canopy outline and centre ± `size` |

plus a private one over the tier-sorted envelopes for the asphalt pass.
Markings are not indexed: there are few, and the editors move them.

- `world.queryVisible(kind, rect, margin?)` — the frame's rectangle, grown by
  `margin`. `World.draw()` uses it for the road borders, the lane and parking
  marks, and the item placeholders.
- `world.queryNear(kind, x, y, radius)` — the square around a point: a
  superset of everything within `radius`. The caller keeps its own exact test
  (`Camera`'s distance checks, the item render radius), so the result is the
  same as before, minus the scan. `IWorld.queryNear` is optional: a world
  without it (the simple road) is scanned whole.

An index is built on first use and rebuilt when its source is another array,
has another length, or starts or ends with another object — which is how
generation changes roads, buildings and trees. Graph segments are edited in
place, so their index also follows `graphRevision`: code that moves a graph
point outside the world editor must call `world.markGraphChanged()`.

Measured in Node on the city world (canvas calls stubbed, one frame):

| Frame                       | Before  | After  |
| --------------------------- | ------- | ------ |
| `World.draw`, zoom 1        | 9.2 ms  | 1.2 ms |
| `World.draw`, zoom 4        | 9.5 ms  | 1.9 ms |
| `Camera.render`, range 1000 | 41.7 ms | 2.5 ms |

## One visible rectangle per frame

Every host computes `const visible = viewport.getVisibleBounds()` once in its
draw and passes it on:

- `world.draw(ctx, { screenBounds: visible, … })` — roads, marks, markings,
  item placeholders, and the cars it is given (the highlighted `bestCar` is
  never culled: its sensor rays reach past the margin).
- `carCullBounds(visible)` (`ts/simulator/training/simulatorCarDrawPlan.ts`)
  → the bounds of `drawSimulatorCars`. `buildSimulatorCarDrawPlan` leaves a
  regular car outside them out **before** converting it to draw data.
- `shell.drawHeatmap(visible)`.
- The traffic simulator and the landing preview skip off-screen cars.
- `WorldEditor.draw()` passes it to each tool's `display(visible)`; the graph
  tool skips the segments and points outside it.

The mini-map has its own window (`size / scaler` world px around the view
point) and strokes only the roads inside it.

## Reference notes

Detailed notes that used to live in `AGENTS.md`, in the order the problems were found. `AGENTS.md` keeps the rule each one supports as one line; the reasoning, the names and the history are here. A quoted line under a heading says what has changed since.

### Shortest path

`Graph.getShortestPath` builds a per-call adjacency list keyed by `"x,y"` and runs Dijkstra over a binary min-heap (`ts/math/minHeap.ts`); ties settle in `graph.points` order. It only reads the graph and keeps no bookkeeping on `Point`s. An unreachable target returns `[]`.

### Tree placement spatial index (`OwnerGrid`)

> Today `OwnerGrid` is `CellIndex` under its generation-time name (see "Static-geometry index" above).

`wgGenerateTrees` (`ts/world/generation/treeGenerator.ts`) previously tested every candidate point against **all** illegal polygons (buildings + road envelopes) via `Polygon.distanceToPoint`/`containsPoint` (O(candidates × polygons × edges)) — this froze the browser for minutes on large imported OSM maps ("Regenerate items"). `OwnerGrid` (`ts/world/generation/ownerGrid.ts`) is a private, generation-only uniform hash grid (same `Int32Array` stamp-dedup as `SpatialHashGrid`) that maps cells → **owner ids** rather than segments: illegal-polygon edges are bucketed by polygon index, placed trees by tree index. Each candidate queries `radius = treeSize * 2` (the widest check) and runs exact tests on only the nearby owners. It is **not** `SpatialHashGrid` because that grid returns raw `[Point, Point]` edges (no owner mapping, can't index points). Behaviour-preserving: any point relevant to the inside/near/close checks has an edge within `treeSize * 2`. Documented in [docs/Math.md](docs/Math.md) "Owner Grid — tree placement". Building placement (`wgGenerateBuildings`, `ts/world/generation/buildingGenerator.ts`) was not the bottleneck and is unchanged.

### Time-sliced world generation + progress overlay (perf)

Large OSM imports froze the tab (and tripped the browser "page unresponsive" dialog) because JSON parse → OSM parse → marking placement → road/building/tree generation all ran synchronously. Generation is now **cooperatively time-sliced** via `ts/world/generation/generationProgress.ts` (`runChunkedGenerator(gen, onProgress, budgetMs = 12)` pumps a `Generator<number, T>` that yields `[0,1]` progress, returning to the browser via `setTimeout(0)` whenever a slice exceeds ~12 ms; plus `drainGenerator`/`yieldToBrowser`/`GenerationProgress`). `WorldGenerator.generateAsync(world, { roads, buildings, trees, onProgress })` splits `[0,1]` across active stages; `World.generateAsync` wraps it and clears the draw-order cache after. The **sync** `generate`/`generateRoads`/`generateBuildings`/`generateTrees` remain (they `drainGenerator` the same generators) so tests and non-UI callers get **identical** output. The overlay is the `<generation-progress>` custom element (`ts/ui/molecules/generationProgress.ts`); `WorldEditor.parseOsmData` (now `async`) shows it first, and both import and the ♻️ Regenerate items action drive `generateAsync`. A `#generating` guard blocks re-entrancy. Documented in [docs/Math.md](docs/Math.md) "Time-sliced world generation" and [docs/WorldEditor.md](docs/WorldEditor.md) "Non-blocking import".

### Grid-accelerated chunked union (`unionGen`) (perf)

`Polygon.union`'s O(n²) all-pairs bbox scan (run with no yields) was the "finding places" freeze for both road and building generation. `unionGen(polygons)` (`ts/world/generation/chunkedUnion.ts`) produces the **same segment set AND order** as `Polygon.union` but finds overlapping candidate pairs via an `OwnerGrid` (near-linear) and yields progress across its two phases (break, then interior-segment cull). Order preservation: candidates are visited in ascending index order (matching `Polygon.multiBreak`'s `i<j`); the interior test discards a segment iff some polygon contains its midpoint (identical to the linear scan). Used by `wgGenerateRoadsGen` (`worldGenerator.ts`) and `wgGenerateBuildingsGen` (`buildingGenerator.ts`). `Polygon.union`/`multiBreak` are unchanged (still used by other callers/tests).

### Grid-indexed building footprint filter (perf)

The building de-overlap step was an O(n²) all-pairs scan (the "placing buildings" bottleneck, ~99% of large-import time). Replaced with a **forward-greedy filter over an `OwnerGrid`** of kept bases (each candidate tests only nearby keepers; query radius covers `maxExtent*2 + spacing`), producing the **identical** survivor set/order (forward greedy in original index order == the original "keep iff no earlier-kept base collides"). Lives in `ts/world/generation/buildingGenerator.ts`. Guarded by a non-overlap/spacing invariant + determinism test in `tests/unit/world/generation/worldGenerator.test.ts`.

### Chunked OSM parse (`Osm.parseRoadsChunked`)

`Osm.parseRoads` is now a thin sync drain wrapper over the generator `parseRoadsChunked`, which yields `[0,1]` progress at every O(map-size) loop: a **single-pass partition** of `data.elements` into nodes/ways with lat/lon bounds computed inline (removed the double `.filter()` and the `Math.min(...hugeArray)` spread — the latter risked a call-stack overflow), node→Point conversion, the marking-kind + ref-count passes, the way→Segment loop, and marking assembly. `WorldEditor.parseOsmData` drives it via `runChunkedGenerator` and yields between OSM marking placements (`expandDirectionalMarking` takes a per-node incident-segment list from a `"x,y"` endpoint index built once, so it no longer scans all segments per stop/yield seed). Only native `JSON.parse` stays synchronous (shown behind the overlay as "Reading data…"); offloading it would need a Web Worker. The editor test mocks `Osm.parseRoadsChunked` (a generator) rather than `parseRoads`.

### Draw-order cache count key

`World.#getDrawOrderedEnvelopes` keys its tier-sorted-envelope cache on the world's graph revision **and** `this.envelopes.length` — async generation repopulates the (stable-reference) envelopes array without a graph change, so a revision-only key would serve the pre-generation (empty) set and leave imported roads unfilled until the next graph change (they only appeared after clicking Regenerate items).

### Time-sliced world loading on the simulator pages (perf)

Opening `Ashkelon_city.world` (18,468 points, 19,854 segments) froze every simulator page: `World.load` took about 2.1 s, of which `WorldGenerator.generateRoads` (the envelope union) was about 1.7 s — `Graph.load` itself is 47 ms. `World.load` is now `drainGenerator(World.loadGen(info))`: `loadGen` is the same code as a generator that yields the road stage's `[0, 1]` progress (`WorldGenerator.generateRoadsGen`), so the blocking and the sliced load cannot differ. `prebuildWorld(raw, onProgress)` (`ts/world/loader/loadWorld.ts`) validates `raw`, pumps `loadGen` with `runChunkedGenerator` in `WORLD_LOAD_SLICE_MS` (40 ms) slices and keeps the finished world in a `WeakMap` keyed by `raw`; the next `loadWorld(raw)` / `loadWorldOrEmpty(raw)` with the SAME object takes it out (once — a `World` is mutable and never shared) and returns at once. A missing, invalid or unbuildable `raw` keeps nothing, so the later synchronous load reports the problem exactly as before.

The page side is `SimulatorPageHost.prebuildWorld(raw)`: it shows `<generation-progress>` ("Loading world…") only when the build outlasts `WORLD_OVERLAY_DELAY_MS` (150 ms), so small worlds never flash an overlay. Each simulator `entry.ts` awaits `host.prebuildActiveWorld()` before constructing its simulator (the simulators' constructors stay synchronous), and a world picked later goes through the shell's `switchWorld(raw, apply)`: the current world keeps running while the new one is built, and when picks overlap only the latest is applied. `tests/e2e/world-loading.spec.ts` picks the city world and checks that the page keeps painting frames behind the overlay.

The slice is 40 ms, not generation's 12 ms: on a page whose simulation is running, every yield waits for a frame, and with 12 ms slices the city world took 7.7 s to open; with 40 ms it takes about 5.3 s, which is what the build costs there. (The same build is about 1.1 s at start-up. On a page that has already been simulating, the union's hot functions — `getIntersection`, `Polygon.containsPoint`, `Polygon.break` — run about four times slower; a blocking load there was just as slow. Measured in Chrome with the CPU profiler; the cause was not investigated.)

**Still blocking:** the tail of `loadGen` after the road stage (marking re-anchoring, about 0.4 s of a 0.85 s step on the city world) does not yield, and the first DRAW of a city-sized world builds the static indexes and the signage caches in one go (about 0.9 s at start-up, down from about 5 s — see the next note).

### Chain starts in `orderSegmentWalk` come from a cursor (perf)

Profiling that first draw showed 4.1 s of a 5.0 s frame in `computeOneWayArrowPlacements` → `orderSegmentWalk`. The walk covers a component in chains; for each new chain it looked for the first unvisited segment with a free endpoint by iterating the whole `unvisited` set. A city's one-way network is one component walked in thousands of chains, most of them started after the free endpoints are used up, so every start scanned everything left: quadratic. The existing complexity test did not see it because the scan is map lookups, not `Point.equals`. Chain starts now come from two forward-only cursors (segments with a free endpoint, then any segment, both in component order) — the same segment and start point as before, in O(n) over the whole walk. The city's one-way arrows went from about 4 s to 0.66 s. `tests/unit/world/streetWalk.test.ts` compares the walk piece by piece with a slow reference on 25 seeded meshes, and `tests/unit/benchmark/complexity.test.ts` bounds the growth of its map lookups (the old code measured 7.8× for 4.1× the segments).

### Endpoint-hash indexing in signage/traffic (perf)

After generation was chunked, the remaining large-OSM freeze (profiled: `Point.equals` 45%, `Segment.includes` 29%, `sharesEndpoint`/`orderSegmentWalk`/`buildConnectedComponents`, `#getCrossroads`, all under `World.draw()`) was **O(n²) endpoint matching** run once per import to build the signage/crossroad caches. Fixed by replacing `Point.equals` scans with `"x,y"` hash-key lookups (exact, since `Point.equals` is an exact x/y compare): `streetWalk.ts` `buildConnectedComponents` (flood fill over an endpoint index instead of the O(n²)–O(n³) repeated `sharesEndpoint` rescan) and `orderSegmentWalk` (O(1) free-endpoint/degree lookups); `trafficManager.#getCrossroads` (endpoint-degree map instead of O(points × segments)); `roadSignage.computeSpeedSignPlacements` (endpoint index replaces both the per-point `getSegmentsWithPoint` filter and the O(speedSegs²) equal-`maxSpeed` union-find). All output-preserving (crossroads/walks byte-identical; component internal order may differ but only shifts label start choice, which the canvas-masked visual tests don't check). Guarded by a brute-force equivalence test in `tests/unit/world/streetWalk.test.ts`. These run inside the draw loop, so they must stay near-linear — do NOT reintroduce `Point.equals`/`Segment.includes` pairwise scans over all segments.

### Traffic-manager control-center caching (perf)

`TrafficManager.#getCrossroads()` is `O(points × segments)` (calls `Segment.includes`→`Point.equals` for every point×segment pair) — running it every frame froze the app on large OSM imports (~76% of frame time). It is now cached per graph revision, and control centers are rebuilt only when a cheap signature (graph revision + `Light` count + `Light` positions) changes via `#refreshControlCenters(graphRevision)`. `syncControlCenters(graphRevision)` takes `World.graphRevision` from `World.draw()` and only maintains these caches — it never advances the light clock (see "Simulation time" below) and never hashes the graph (the constructor takes the starting revision as its 3rd argument). Overrides don't change the signature, so cycling/pausing a light never triggers an `O(n²)` rebuild.

### Graph revision is the cache key — no `Graph.hash()` in a draw (perf)

`Graph.hash()` is `O(n × metadata)`. Every graph-derived cache — the traffic manager's crossroads/control centers, `World.#getDrawOrderedEnvelopes`, and the four `WorldSignageRenderer` placement caches — is keyed by `World.graphRevision`, a number, so `World.draw()` computes no hash at all. The revision changes in exactly two ways: `world.markGraphChanged()` (a caller that edited the graph in place says so), and `world.syncGraphRevision()` — the change detector for a host whose tools edit the graph freely. Only the world editor calls the latter, once per frame at the top of `WorldEditor.draw()`: it hashes the graph, bumps the revision when the hash differs from the previous call, and returns the hash (which the editor also uses to trigger road regeneration). Simulators load a world and only read its graph, so they never hash it. The signage renderer takes the revision as an explicit argument of each `draw*` method (`drawRoadNames(ctx, graph, graphRevision, zoom, screenBounds)`). There is no `WorldDrawOptions.graphHash`, `setFrameHash` or `#frameGraphHash` any more — do not reintroduce hash threading; if new code mutates a graph outside the editor, it must call `markGraphChanged()`.

### Bitmaps for a whole city (`TileCache`)

The Rush Hour page shows a whole city, where culling does not help: stroking every road took up to a second per frame. `TileCache` (`ts/rendering/tileCache.ts`) keeps the picture as square bitmaps of 512 screen px, one set per power of two of the zoom, and copies them. A tile is never enlarged. It makes new tiles for at most 8 ms per frame and shows coarser or finer ones meanwhile; it keeps 120. The owner calls `clear()` when the picture changes. `MiniMap.draw` takes an optional `drawRoads` painter, so the page gives it the same bitmaps; without it the mini-map strokes the roads as before.

`drawFlowCars` puts all cars of a colour into one path without `closePath()`: with it, Chrome spent most of the frame on that path.

Measured with 10,640 cars in `Ashkelon_city`, about 4,400 of them driving, at ×1 (Chrome, Intel graphics, 1920 × 1000): 60 fps at zoom 15, 30, 60 and 90, also while panning; on a busy computer 44 to 52 fps at zoom 60 and 90. Before: 23, 7 and 1 fps at zoom 15, 30 and 90. For about 1.5 s after a jump to another zoom it is slower, while tiles are made.

### Viewport culling of road rendering (perf)

> Today the borders, segments and asphalt envelopes come from the world's static index; the per-item tests named here still run, on that short list.

On large OSM maps `World.draw()` drew every segment/envelope/marking each frame regardless of visibility (~50% of frame time in `drawSegment`/`drawEnvelope`/`stroke`/`fill`/`setLineDash`). `Viewport.getVisibleBounds(margin?)` returns the visible world-space AABB (`VisibleWorldRect`, mirrors the `reset()` transform: screen center → `-getOffset()`, one canvas px spans `zoom` world units). Callers pass it as `WorldDrawOptions.screenBounds`; `World.draw()` skips any road envelope, road border, lane marking, parking glyph, bridge polygon, or marking whose AABB (expanded by `WORLD_CULL_MARGIN_PX = 300`) lies off-screen, via `pointInView`/`segmentInView`/`polygonInView` — pure free functions exported from `ts/world/worldViewCulling.ts` (no instance state), shared by `World`, `WorldRoadMarkingsRenderer`, and `WorldBridgeRenderer` (see "Bridge shadows & lane-markings skip" below) instead of each owning a private copy. When `screenBounds` is omitted (e.g. tests, off-screen renders) nothing is culled — behavior-preserving fallback. Wired in all five draw sites (world editor + training world-mode + traffic + human-backprop + race). Buildings/trees keep their existing `renderRadius` distance cull (orthogonal). `Viewport.getVisibleBounds` is unit-tested in `tests/unit/viewport/viewport.test.ts`.

### Building/tree/camera centroid pre-filter (perf)

> Today these O(1) tests run only on the items `world.queryNear` returns, not on every building and tree.

`Polygon.distanceToPoint`/`intersectsPolygon` have no bbox short-circuit — they walk every edge/edge-pair regardless of distance, and a tree canopy is a 32-vertex polygon (`TREE_VERTEX_COUNT`). Training on a whole-city OSM import with only a handful of cars was dominated by exactly this: `World.draw()`'s building/tree `renderRadius` cull and `Camera#getPolygons()`'s frustum `filter()` both ran the full polygon math against **every** building/tree in the world every frame. Fixed by caching a `center: Point` centroid + `boundingRadius` on `Building` (mirroring `Tree`'s existing `center`/`size`), then pre-rejecting far items via an O(1) squared-distance check before the expensive path: `World.draw()`'s cull/sort now compares centroids instead of calling `Polygon.distanceToPoint`, and `Camera#getPolygons()` filters `world.buildings`/`world.trees` via `Camera#withinRange(center, margin)` before calling `this.#frustum.filter(...)`. The camera's road-surface loop also swapped `envelope.polygon.distanceToPoint` (O(edges)) for `envelope.skeleton.distanceToPoint` (a single segment, O(1)). See [docs/Math.md](docs/Math.md) "Render-time distance culling for buildings/trees/camera", [docs/Camera.md](docs/Camera.md), and [docs/Viewport.md](docs/Viewport.md).

### Camera road-border + marking distance pre-filter (perf)

> Today the borders come from `world.queryNear('roadBorders', …)`; the distance test still runs on that short list. Markings are still scanned.

After the building/tree pre-filter, the two remaining unfiltered inputs to `CameraFrustum.filter()` still dominated the training frame (`intersectsPolygon` + heavy Minor GC). `Camera#getPolygons()` mapped **all** road-border segments to `new Polygon([p1, p2])` and ran `intersectsPolygon` on each every frame; the `world.markings` loop likewise ran the frustum test per in-front marking. Now road borders are pre-rejected by `s.distanceToPoint(this.center) <= this.range + 1` (the frustum triangle's farthest point is exactly `range` from the camera centre, so this is a correct superset — no popping) before the `.map`/`filter`, and markings are pre-filtered by `#withinRange(m.center, m.width)`. The world editor never hit this (it has no camera 3D view — that's why the editor stayed fast while training tanked).

### Camera projection allocation & depth-fade (perf)

Once geometry was culled the frame became projection-bound (`subtract`/`projectPoint`/`distanceToPoint`). `CameraFrustum.projectPoint()` allocated a `new Segment(center, tip)` **and** a `new Point(x, y)` per projected vertex — the forward axis only changes when the camera moves, so it is now built once per frame in `updateFrustumPoints` (`#projSegment`) and the camera position is reused from `#center` (same coords). `Camera.render()` computed each polygon's depth (for the alpha fade) with `Polygon.distanceToPoint` (projects the camera onto every edge + spreads an array, per polygon) — now replaced with the nearest **vertex** squared-distance scan (O(points), no allocation), visually equivalent for the fade.

### Cached envelope AABBs + viewport-culled signage + static-world hash (perf)

> Today the draw-order cache holds a `StaticIndex` over the tier-sorted envelopes instead of the parallel `bounds` array described in (1).

After the above, the profile showed `polygonInView` (~17%), per-frame `Graph.hash` (~13%), and unculled signage (`drawOneWayArrows` ~10%). Three fixes: (1) `World.#drawOrderCache` now stores a parallel `bounds: Aabb[]` (via `polygonBounds`, `ts/world/worldViewCulling.ts`) computed once per graph-revision change, and the asphalt loop culls with the O(1) `aabbInView(bounds[i], screenBounds)` instead of re-walking every rounded envelope polygon's points each frame; the bridge `drawDetails` loop was reordered to check `bridge` before `polygonInView`. (2) Every `WorldSignageRenderer.draw*` method (one-way arrows, road names, speed limits, shields, exit signs) now takes `screenBounds` and skips off-screen placements via `pointInView` (widened to accept any `{ x, y }`). (3) The training world graph is static, so No simulator computes a graph hash per frame: the caches are keyed by `World.graphRevision` (see "Graph revision is the cache key"), which stays put because a simulator never edits its world's graph. Remaining cost is the inherent 3D projection of on-screen polygons.
