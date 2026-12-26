# Mathematical Foundations

All geometric and spatial logic lives in `ts/math/`. These primitives power road generation, collision detection, sensor ray-casting, pathfinding, and 3D projection.

---

## Geometric Primitives (`ts/math/primitives/`)

### Point (`point.ts`)

The fundamental 2D/3D position unit used throughout the project.

```typescript
class Point {
  x: number;
  y: number;
  z: number; // Used for 3D projection (height), default: 0
  intersection?: boolean; // Flag for polygon union operations

  equals(point: Point): boolean;
}
```

> Drawing is done via `drawPoint(ctx, point, options?)` from `ts/rendering/pointRenderer.ts`.

**Usage**: Road graph nodes, polygon vertices, car positions, intersection detection results, 3D projected screen coordinates.

---

### Segment (`segment.ts`)

A directed line between two points. The fundamental edge unit for roads, borders, and rays.

```typescript
class Segment {
  p1: Point; // Start point
  p2: Point; // End point
  oneWay: boolean; // Directed edge flag (for one-way roads)
  separated: boolean; // Hard-separation flag (solid center line, collision border)
  // Optional OSM metadata (populated by Osm.parseRoads, preserved by Graph.load)
  highwayType?: string; // e.g. 'motorway', 'primary', 'residential'
  name?: string; // Road name (rendered as label when zoomed in)
  lanes?: number; // Total lane count (drives per-segment road width)
  surface?: string; // e.g. 'asphalt', 'paving_stones'
  maxSpeed?: number; // Parsed from maxspeed tag (km/h)
  ref?: string; // Road reference number (e.g. 'A1') — rendered as shield sign
  destination?: string; // Exit destination (on _link roads) — gantry sign text
  destinationRef?: string; // Exit destination ref (e.g. 'A1→Tel Aviv')
  bridge?: boolean; // true when bridge=yes — renders drop shadow
  layer?: number; // Elevation layer (parsed from layer tag)
  laneMarkings?: boolean; // false when lane_markings=no — skips lane markings
  roundabout?: boolean; // true when junction=roundabout
  nameEn?: string; // English name fallback (name:en tag)
  maxspeedType?: string; // Speed-limit source (maxspeed:type tag)

  constructor(
    p1: Point,
    p2: Point,
    oneWay = false,
    separated = false,
    metadata?: {
      highwayType?: string;
      name?: string;
      lanes?: number;
      surface?: string;
      maxSpeed?: number;
      ref?: string;
      destination?: string;
      destinationRef?: string;
      bridge?: boolean;
      layer?: number;
      laneMarkings?: boolean;
      roundabout?: boolean;
      nameEn?: string;
      maxspeedType?: string;
    },
  );

  length(): number;
  directionVector(): Point; // Normalized p1→p2 direction
  equals(segment: Segment): boolean;
  includes(point: Point): boolean;
  distanceToPoint(point: Point): number;
  projectPoint(point: Point): { point: Point; offset: number };
}
```

The optional OSM metadata fields are `undefined` for hand-drawn graph segments
and for legacy saved worlds that predate the OSM lane import. Road generation
defaults to 2 lanes when `lanes` is `undefined`, preserving the original
`world.roadWidth = 100` behavior. See [World Editor → OSM Import](WorldEditor.md#osm-import--lane-metadata)
for how lane count drives per-segment road width.

The `name`, `maxSpeed`, `ref`, `destination`, and `nameEn` fields also drive
on-road signage placement (street labels, speed-limit signs, road shield signs,
and exit destination signs) via the pure-placement module
`ts/world/roadSignage.ts`, and all are folded into `Graph.hash()` — together
with `highwayType`, which drives the tier draw order, shield colours and
exit-sign placement — so metadata edits invalidate the world's cached
placements and draw order. The `bridge` and
`layer` fields drive bridge shadow rendering; `laneMarkings: false` skips lane
markings on a per-segment basis.

The `highwayType` field also drives asphalt envelope draw order via
`ts/world/roadTiers.ts`: higher-class roads (motorway=9) draw on top of
lower-class ones (track=1) at overlaps, with hand-drawn/untagged roads at the
bottom (rank 0). This is a rendering-only tier sort — white borders, lane
markings, arrows, and signage stay globally on top.

> Drawing is done via `drawSegment(ctx, segment, options?)` from `ts/rendering/segmentRenderer.ts`.

**Key methods:**

#### `distanceToPoint(p: Point): number`

Perpendicular distance from a point to the segment line, clamped to segment bounds:

```
1. Project point onto segment axis
2. Clamp projection to [p1, p2] range
3. Return distance from point to clamped projection
```

If the projection falls before p1 or after p2, the distance is to the nearest endpoint.

#### `projectPoint(p: Point): { point: Point; offset: number }`

Projects a point onto the segment axis:

- `point`: The closest point on the segment to `p`
- `offset`: Normalized position along segment (0 = at p1, 1 = at p2, can exceed bounds)

Used extensively for: car progress tracking along corridors, sensor ray starting position, collision correction.

#### `directionVector(): Point`

Unit vector from p1 to p2. Used for:

- Marking orientation (which way does the stop line face?)
- Car spawn heading calculation

**Usage**: Road edges, sensor rays, graph connections, marking axes, corridor skeletons.

---

### Polygon (`polygon.ts`)

A closed shape defined by ordered vertices. The workhorse of collision detection and road generation.

```typescript
class Polygon {
  points: Point[];
  segments: Segment[]; // Auto-generated from consecutive point pairs + closing segment

  // Static operations (road generation)
  static union(polygons: Polygon[]): Segment[];
  static break(poly1: Polygon, poly2: Polygon): void;

  // Instance methods
  containsPoint(p: Point): boolean;
  containsPolygon(poly: Polygon): boolean;
  intersectsPolygon(poly: Polygon): boolean;
  distanceToPoint(p: Point): number;
  distanceToPolygon(poly: Polygon): number;
}
```

> Drawing is done via `drawPolygon(ctx, polygon, options?)` from `ts/rendering/polygonRenderer.ts`. Envelopes delegate to `drawPolygon` via `drawEnvelope` from `ts/rendering/envelopeRenderer.ts`.

**Critical algorithms:**

#### `Polygon.union(polygons: Polygon[]): Segment[]` — Road Border Generation

The core algorithm for creating clean road edges from overlapping road surfaces:

```
1. For every pair of polygons (i, j):
   call break(polygons[i], polygons[j])
   → Splits segments at intersection points

2. For each segment in each polygon:
   if segment midpoint is inside ANY other polygon:
     mark as "internal" (discard)
   else:
     mark as "external" (keep)

3. Return only external segments
   → These form the clean outer boundary
```

**Result**: Overlapping road envelopes merge into a single clean border. No internal edges between adjacent roads.

#### `Polygon.break(poly1: Polygon, poly2: Polygon): void` — Intersection Splitting

For each segment in poly1, check intersection with all segments of poly2. Where they cross, split both segments at the intersection point:

```
For each seg_a in poly1:
  For each seg_b in poly2:
    intersection = getIntersection(seg_a.p1, seg_a.p2, seg_b.p1, seg_b.p2)
    if intersection exists:
      Split seg_a at intersection point (mark as intersection: true)
      Split seg_b at intersection point (mark as intersection: true)
```

After breaking, each polygon's segments array is rebuilt with the new split points.

#### `containsPoint(p: Point): boolean` — Ray Casting Algorithm

```
Cast a horizontal ray from point p toward +infinity
Count how many polygon edges the ray crosses
if (count is odd) → point is INSIDE
if (count is even) → point is OUTSIDE
```

Used for: determining if road points are inside building footprints, testing if polygon union segments are internal.

#### `intersectsPolygon(poly: Polygon): boolean` — Collision Detection

```
1. Check if any segment of this polygon intersects any segment of other polygon
   → Uses getIntersection() for each pair
2. OR check if either polygon fully contains the other
   → Uses containsPoint() on vertices
3. Return true if any check passes
```

Used for: car collision detection, building overlap testing, camera frustum culling.

**Usage**: Car bodies (rotated rectangles), road envelopes, building footprints, tree bases, marking shapes, camera frustum.

---

### Envelope (`envelope.ts`)

Generates a rounded rectangular polygon around a line segment. This is how road surfaces are created.

```typescript
class Envelope {
  #skeleton: Segment; // The central axis (road center line) — private
  readonly skeleton: Segment; // Public getter for #skeleton (used by renderer)
  polygon: Polygon; // The generated shape (road surface)

  constructor(
    skeleton: Segment,
    width: number,
    roundness: number,
    generatedPolygon?: Polygon,
  );
}
```

**Generation algorithm** (`#generatePolygon`):

```
1. Calculate perpendicular direction to skeleton segment
   perpDir = normalize(rotate90(p2 - p1))

2. At p1: generate `roundness` points along a semicircular arc
   for i = 0 to roundness-1:
     angle = interpolate from -90° to +90° (relative to perpendicular)
     point_i = p1 + rotate(perpDir * width/2, angle)

3. At p2: generate `roundness` points along opposite semicircular arc
   for i = 0 to roundness-1:
     angle = interpolate from +90° to +270°
     point_i = p2 + rotate(perpDir * width/2, angle)

4. Connect all points to form closed polygon
   Result: A "pill" or "stadium" shape around the segment
```

**Parameters:**

| Parameter   | Effect                                                   |
| ----------- | -------------------------------------------------------- |
| `width`     | Total width of the envelope (road width)                 |
| `roundness` | Arc points per end (1 = rectangle, 10+ = smooth rounded) |

**Usage:**

- Road surface generation: graph segments → envelopes → Polygon.union → borders
- Building placement guides: wider envelopes define building zones
- Corridor generation: racing path wrapped in collision boundaries

---

## Graph System (`ts/math/graph/graph.ts`)

Represents the road network as nodes (intersections) and edges (road segments).

```typescript
class Graph {
  points: Point[];
  segments: Segment[];

  // Modification
  addPoint(point: Point): void;
  removePoint(point: Point): void; // Also removes connected segments
  tryAddPoint(point: Point): boolean; // Rejects if too close to existing
  addSegment(segment: Segment): void;
  removeSegment(segment: Segment): void;
  tryAddSegment(segment: Segment): boolean; // Rejects duplicates

  // Queries
  containsPoint(point: Point): boolean;
  containsSegment(segment: Segment): boolean;
  getSegmentsWithPoint(point: Point): Segment[];
  getSegmentsLeavingFromPoint(point: Point): Segment[]; // One-way aware
  dispose(): void;
  hash(): string; // For change detection

  // Pathfinding
  getShortestPath(start: Point, end: Point): Segment[];

  static load(info: any): Graph;
}
```

### Shortest Path — Dijkstra's Algorithm

`Graph.getShortestPath` builds an adjacency list for the call (nodes keyed by
exact `"x,y"`, a one-way segment contributing only its p1→p2 edge) and runs
Dijkstra over a binary min-heap (`ts/math/minHeap.ts`), so the cost is
`O((points + segments) · log points)` instead of the earlier quadratic scan.
Equal-distance candidates settle in `graph.points` order. The graph is only
read; an unreachable target returns `[]`.

```
1. Initialize:
   - All distances = Infinity
   - start.distance = 0; push start on the heap

2. While the heap is not empty:
   - current = pop the entry with minimum distance (skip if already settled)
   - Mark current as settled; stop when it is the end node
   - For each edge leaving current:
     - newDist = current.distance + edge.length
     - If newDist < neighbor.distance:
       - neighbor.distance = newDist
       - neighbor.previous = current
       - push neighbor on the heap

3. Trace path from end back to start via .previous links
4. Return as Segment[] array

One-way enforcement:
   - a one-way segment adds an edge only from its p1
     (the same rule as getSegmentsLeavingFromPoint())
   - Bidirectional segments work in both directions
```

**Usage**: Road network editing, corridor generation for races (start marking → target marking), computing training paths.

---

## Math Utilities (`ts/math/utils.ts`)

Core mathematical functions used throughout the project.

### Vector Operations

| Function    | Signature                      | Description                          |
| ----------- | ------------------------------ | ------------------------------------ |
| `add`       | `(p1, p2) → Point`             | Vector addition                      |
| `subtract`  | `(p1, p2) → Point`             | Vector subtraction (p1 - p2)         |
| `scale`     | `(p, scaler) → Point`          | Scalar multiplication                |
| `normalize` | `(p) → Point`                  | Unit vector (magnitude = 1)          |
| `magnitude` | `(p) → number`                 | Vector length (√(x² + y²))           |
| `dot`       | `(p1, p2) → number`            | Dot product (x1*x2 + y1*y2)          |
| `cross`     | `(p1, p2) → number`            | 2D cross product (x1*y2 - y1*x2)     |
| `angle`     | `(p) → number`                 | Angle of vector from positive x-axis |
| `rotate`    | `(point, angle) → Point`       | Rotate vector around origin          |
| `translate` | `(loc, angle, offset) → Point` | Move point by angle + distance       |

### Interpolation

| Function            | Signature                           | Description                             |
| ------------------- | ----------------------------------- | --------------------------------------- |
| `lerp(a, b, t)`     | `(number, number, number) → number` | Linear interpolation: `a + (b - a) * t` |
| `lerp2D(p1, p2, t)` | `(Point, Point, number) → Point`    | Interpolate between two points          |
| `invLerp(a, b, v)`  | `(number, number, number) → number` | Inverse lerp: find `t` given value `v`  |

**`lerp` is used extensively for:**

- Camera smoothing (position interpolation)
- Neural network mutation (weight perturbation)
- Animation easing
- Canvas rotation smoothing (phone controls)

### Geometry

| Function                                   | Description                              |
| ------------------------------------------ | ---------------------------------------- |
| `distance(p1, p2)`                         | Euclidean distance between two points    |
| `average(p1, p2)`                          | Midpoint between two points              |
| `getIntersection(A, B, C, D)`              | Line-line intersection of segments AB/CD |
| `getFake3dPoint(point, viewPoint, height)` | Pseudo-3D perspective for top-down view  |
| `degToRad(deg)`                            | Degrees to radians conversion            |

### Nearest-Point Queries

| Function                                       | Description                           |
| ---------------------------------------------- | ------------------------------------- |
| `getNearestPoint(loc, points, threshold?)`     | Find closest point within threshold   |
| `getNearestSegment(loc, segments, threshold?)` | Find closest segment within threshold |

### `getIntersection(A, B, C, D)` — Line-Line Intersection

The most critical utility function — used by sensors, collision detection, and polygon operations.

```typescript
function getIntersection(
  A: Point,
  B: Point, // First segment
  C: Point,
  D: Point, // Second segment
): { x: number; y: number; offset: number } | null;
```

**Algorithm** (parametric line equations):

```
denominator = (D.x - C.x)(B.y - A.y) - (D.y - C.y)(B.x - A.x)

if (denominator === 0) return null  // Parallel lines

t = ((D.x - C.x)(A.y - C.y) - (D.y - C.y)(A.x - C.x)) / denominator
u = ((C.x - A.x)(A.y - C.y) - (C.y - A.y)(A.x - C.x)) / denominator

if (0 ≤ t ≤ 1 AND 0 ≤ u ≤ 1):
  return {
    x: lerp(A.x, B.x, t),
    y: lerp(A.y, B.y, t),
    offset: t   // 0 = at A, 1 = at B
  }
else:
  return null   // Intersection outside segment bounds
```

**The `offset` return value is crucial:**

- For sensors: offset = 0 means obstacle at car position, offset = 1 means at max ray length
- For collision: any valid intersection means polygons overlap
- For polygon breaking: offset determines where to split the segment

### `getIntersectionOffset(A, B, C, D)` — Allocation-Free Variant

```typescript
function getIntersectionOffset(A: Point, B: Point, C: Point, D: Point): number;
```

Returns just the parametric offset `t` (0..1) where AB crosses CD, or `-1` if
there is no intersection. It computes the same math as `getIntersection` but
returns **nothing on the heap** — no `{x, y, offset}` object is allocated.

This exists purely for hot loops that run thousands of times per frame and only
need "do they cross / how close", not the actual point:

- **Sensor** `#getReading` uses it to find the closest hit per ray, then builds
  the intersection point **once** for the winning segment via `lerp`.
- **`polysIntersect`** uses it (`offset >= 0`) since it only needs a boolean.

The object-returning `getIntersection` is kept unchanged for callers that need
the coordinates (polygon breaking, etc.). Removing the per-test allocation here
was a measurable reduction in minor GC pauses at large populations.

---

## Spatial Hash Grid (`ts/math/spatialGrid.ts`)

A uniform spatial hash grid for fast range queries over line segments. It is the
foundation that lets the simulator scale to real city maps with thousands of
road-border segments and large car populations: each car's border lookup becomes
proportional to the segments near it instead of scanning the whole map (`O(n)` →
roughly `O(1)`).

**Ownership:** The grid is owned and queried by the simulators
(`TrainingSimulator`, `TrafficSimulator`, `RaceSimulator`), not by `CarPhysics`.
Each simulator calls `queryBordersNearCar()` from the shared
`spatialGridUtils.ts` to get nearby borders, then passes those pre-filtered
polygons to `car.update()`. `CarPhysics.assessDamage()` works solely with the
`polygons` array it receives — no grid dependency.

```typescript
type GridSegment = [Point, Point];

class SpatialHashGrid {
  readonly cellSize: number; // default 150

  constructor(cellSize?: number);
  build(segments: GridSegment[]): void; // clear + insert all
  insert(segment: GridSegment): void; // rasterize into overlapping cells
  query(x: number, y: number, radius: number): GridSegment[]; // unique nearby segments
  clear(): void;
}
```

**How it works:**

- Space is divided into square cells of `cellSize`. Each cell key is `"cx,cy"`.
- `insert` rasterizes a segment into **every cell its bounding box overlaps**, so
  a segment that spans multiple cells is referenced from each.
- `query(x, y, radius)` returns the **unique** segments stored in any cell that
  overlaps the axis-aligned square of half-width `radius` centered on `(x, y)`.

The query intentionally returns a square-region superset rather than an exact
circle — it is a cheap **broad phase**. Callers that need exact range apply a
**narrow phase** distance filter afterward (see `updateWorldCars` in the
[Simulators](Simulators.md) doc). This guarantees no segment within `radius` is
ever missed, regardless of sensor ray length.

**Allocation-free dedup.** A segment that spans several cells appears in each of
them, so `query` must return each segment only once. Rather than allocate a
`Set` per call (one per car per frame), the grid stores **segment indices** in
its cells and keeps a parallel `Int32Array` of per-index "stamps". Each query
bumps a monotonic `queryId` and marks a segment seen by writing that id into its
stamp slot; a numeric compare (`stamp !== queryId`) replaces `Set.has`/`add`.
`build` zero-fills the stamps and resets the counter so stale stamps from a
previous build can never be mistaken for a current-query hit. This removed
thousands of short-lived `Set` allocations per frame.

> ⚠️ The grid assumes many **short** segments (real road borders). It is **not**
> used for simple mode, whose two borders span the entire road (`±1,000,000`) and
> would rasterize into millions of cells. Simple mode passes its 2 borders
> directly via `roadBorders` — no grid created or queried.

---

## Traffic Control Grid (`ts/math/trafficControlGrid.ts`)

A sibling spatial hash grid (same 150px cell size, same allocation-free
`Int32Array`-stamp dedup) that indexes **traffic-light polygons** instead of
road-border segments, for AI traffic-light perception. Each entry stores a
`{ polygon, getState }` pair so the grid is rebuilt only when world **markings**
change while the light **state** is read live at query time via the `getState`
closure — no rebuild is needed when lights cycle.

```typescript
type TrafficControlState = 'green' | 'yellow' | 'red';
interface TrafficControlEntry {
  polygon: Polygon;
  getState: () => TrafficControlState;
}
interface SensorTrafficControl {
  polygon: Polygon;
  state: TrafficControlState;
}

class TrafficControlGrid {
  readonly cellSize: number; // 150
  build(entries: TrafficControlEntry[]): void; // rebuilt on world-markings change
  query(
    x: number,
    y: number,
    radius: number,
    heading?: XY,
  ): SensorTrafficControl[]; // live state read; with a heading only the lights that face it
}
```

`ts/simulation/trafficControlUtils.ts` exposes `buildTrafficControls(world)`
(extract `Light` markings → entries) and `queryTrafficControlsNearCar(grid, car)`
(broad phase + reach filter, mirroring `queryBordersNearCar`). World mode, Live
Traffic Jam, and Racing own one grid each and forward the queried controls into
`car.update(obstacles, trafficControls)` for cars with
`sensor.stateAware === true`. See [Simulators](Simulators.md#traffic-control-grid-tssimulatortrafficcontrolutilsts--tsmathtrafficcontrolgridts).

---

## Heatmap Grid (`ts/math/heatmapGrid.ts`)

A lazy grid-based congestion counter backing the [spatial congestion heatmap
overlay](Simulators.md#spatial-congestion-heatmap-tsmathheatmapgridts--tsrenderingheatmaprendererts).
It reuses the `SpatialHashGrid` cell size (150px) for visual consistency, but is
otherwise independent: it counts **car occupancy** per cell, not segments.

```typescript
class HeatmapCell {
  col: number;
  row: number;
  occupancyFrames: number; // frames where >=1 car was in this cell
  idleFrames: number; // frames where a car in the cell was near-stationary
  lostFrames: number; // speed lost there, for cars that report `lost` (Rush Hour)
}

class HeatmapGrid {
  readonly cellSize: number; // default 150
  get totalFrames(): number; // frames since recording started
  record(cars: Car[]): void; // O(cars)/frame, O(1) cell lookup
  getHeatmapData(): HeatmapCell[]; // live cells (lazily created)
  reset(): void; // clear counters
}
```

- **Lazy cells** — a `Map<string, HeatmapCell>` keyed by `"col,row"`. Cells are
  created on first write, so memory is proportional to the area that has ever
  seen traffic, not the full map. No `worldWidth`/`worldHeight` is required.
- **Idle detection** — a car is idle when `|car.speed| < 0.5` px/frame.
  Damaged cars are skipped entirely.
- **`reset()`** — clears all counters; called on simulation restart, world
  change, race init, and when the overlay is toggled off.

The matching renderer (`ts/rendering/heatmapRenderer.ts`) lives in
`ts/rendering/` and paints the grid as a viewport-culled translucent overlay
(blue → cyan → yellow → red).

---

## Cell index and static index (`ts/math/cellIndex.ts`, `ts/math/staticIndex.ts`)

Every uniform grid in the project is one class, `CellIndex`: a `Map` from a
cell key to the ids whose box touches that cell, plus a per-query stamp array
so a query returns each id once without allocating a `Set`.

```typescript
class CellIndex {
  constructor(cellSize: number);
  insertBounds(minX, minY, maxX, maxY, id): void; // every cell the box overlaps
  insertPoint(x, y, id): void;
  queryRect(minX, minY, maxX, maxY, out?): number[]; // unique ids, cell-visit order
  query(x, y, radius, out?): number[]; // the square around a point
  clear(): void;
}
```

`SpatialHashGrid` (ids are segment numbers), `TrafficControlGrid` (ids are
light entries) and `OwnerGrid` (ids are polygon or tree numbers) are thin
wrappers over it, so there is one place to fix a grid bug.

`StaticIndex<T>` is the fourth user, for a list that does not change between
queries (road borders, envelopes, graph segments, buildings, trees). It stores
one box per item and answers `queryRect` with **exactly** the items whose box
overlaps the rectangle, **in list order** — the same result as
`items.filter(overlaps)`, without the scan. A rectangle that covers more cells
than there are items is answered by testing every box, so zooming all the way
out never costs more than the scan it replaced. `World` owns one per kind and
exposes them as `world.queryVisible(kind, rect)` and
`world.queryNear(kind, x, y, radius)`; see
[Performance § Static-geometry index](Performance.md#static-geometry-index).

Tested against brute force with seeded random boxes in
`tests/unit/math/staticIndex.test.ts` and on a generated road grid in
`tests/unit/world/worldStaticIndex.test.ts`.

---

## Owner Grid — tree placement (`ts/world/generation/ownerGrid.ts`)

A fourth member of the spatial-grid family, private to world generation. Tree
placement (`wgGenerateTrees`) rejects a candidate point if it is inside/near an
illegal polygon (buildings + road envelopes), too close to an already-placed
tree, or "in the middle of nowhere" (no polygon within `treeSize * 2`).
Previously each check scanned **every** illegal polygon with
`Polygon.distanceToPoint` (itself O(edges)), making generation
O(candidates × polygons × edges) — on large imported OSM maps this froze the
browser for minutes.

`OwnerGrid` fixes it by indexing cells → **owner ids** instead of segments:

```typescript
class OwnerGrid {
  constructor(cellSize: number);
  insertBounds(minX, minY, maxX, maxY, id: number): void; // rasterize a bbox
  insertPoint(x, y, id: number): void; // point owner (placed tree)
  query(x, y, radius): number[]; // unique owner ids in the square region
}
```

- Illegal-polygon **edges** are bucketed once up front, tagged with their
  polygon index; placed **trees** go in a second `OwnerGrid` as point owners.
- Each candidate calls `query()` with `radius = treeSize * 2` (the widest check)
  and runs the exact `containsPoint`/`distanceToPoint`/tree-distance tests on
  only the returned owners.
- Same allocation-free dedup as `SpatialHashGrid` — an `Int32Array` of per-id
  stamps compared against a monotonic `queryId`. The stamp buffer grows by
  doubling as the tree index accumulates owners, keeping reallocation amortized
  O(1).

**Why not reuse `SpatialHashGrid`?** That grid maps cells → **segments** and its
`query()` returns the raw `[Point, Point]` edges — it has no notion of an owner,
so it cannot tell which polygon an edge belongs to (yielding duplicate hits per
polygon) and cannot index points (placed trees). `OwnerGrid` is the same uniform
hash-grid + stamp-dedup technique generalized to return **owner ids**, so a
candidate can map nearby edges back to whole polygons and dedup by owner. Both
are built on the shared `CellIndex` (above); `OwnerGrid` is that class under
its generation-time name.

The result set is behaviour-preserving for all realistic geometry: any point
that matters to the inside/near/close checks has a polygon edge within
`treeSize * 2`, so it is always inside the queried neighbourhood.

---

## Render-time distance culling for buildings/trees/camera (perf)

The same `Polygon.distanceToPoint`-is-O(edges) trap that motivated `OwnerGrid`
above also hit the **render** path once whole-city OSM imports were common:
tree canopies are 32-vertex polygons (`TREE_VERTEX_COUNT` in
`ts/world/items/tree.ts`), so calling `Polygon.distanceToPoint`/`intersectsPolygon`
on every building/tree in the world, every frame, dominated frame time
(profiled: `Segment.projectPoint` ~20%, `Polygon.intersectsPolygon` ~12%,
`Polygon.distanceToPoint` ~12% self time on a big city with only 5 training cars).
Neither `Polygon.intersectsPolygon` nor `distanceToPoint` has a bounding-box
short-circuit, so every caller pays the full edge-by-edge cost regardless of
how far away the polygon is.

Fix: cache a cheap **centroid** (`center: Point`) on `Building` (mirroring
`Tree`'s existing `center`/`size` fields) plus a `boundingRadius`, and use O(1)
squared-distance checks against that centroid to reject far-away items BEFORE
running the expensive polygon math:

- `World.draw()`'s building/tree render-radius cull (see
  [Viewport § Viewport Culling](Viewport.md#viewport-culling-getvisiblebounds))
  now filters/sorts by squared centroid distance instead of
  `Polygon.distanceToPoint`.
- `Camera.#getPolygons()` (see [Camera § View Frustum Culling](Camera.md#view-frustum-culling-camerafrustumfilter))
  pre-filters `world.buildings`/`world.trees` by squared centroid distance
  (`Camera#withinRange(center, margin)`) before calling
  `CameraFrustum.filter()`, and the road-surface loop checks the envelope's
  single-segment `skeleton` (O(1)) instead of its multi-point `polygon`
  (O(edges)).

This is the render-time counterpart to `OwnerGrid`'s generation-time fix above:
same root cause (no bbox short-circuit on `Polygon` methods), different phase
of the pipeline. If this pattern resurfaces elsewhere, consider adding a bbox
short-circuit directly to `Polygon.intersectsPolygon`/`distanceToPoint` instead
of scattering per-caller centroid guards.

### Follow-up culling passes

Later profiles on the same whole-city imports surfaced the remaining
unfiltered per-frame scans; all were fixed with the same "cheap reject before
expensive math / cache what doesn't change" principle:

- **Camera road borders & markings** — `Camera.#getPolygons()` mapped every
  road-border segment to a `Polygon` and ran the frustum `intersectsPolygon`
  test on each; markings ran it per in-front marking. Both now distance-reject
  first (`Segment.distanceToPoint(center) <= range + 1` for borders,
  `Camera#withinRange(m.center, m.width)` for markings). The frustum triangle's
  farthest point is exactly `range` from the camera centre, so the border test
  is a correct superset (no popping). See
  [Camera § View Frustum Culling](Camera.md#view-frustum-culling-camerafrustumfilter).
- **Camera projection allocation** — `CameraFrustum.projectPoint()` built a
  `Segment`+`Point` per projected vertex (now cached per frame in
  `updateFrustumPoints`), and `Camera.render()`'s depth fade used
  `Polygon.distanceToPoint` per polygon (now a nearest-vertex squared-distance
  scan). See [Camera § 3D Projection](Camera.md#3d-projection-camerafrustumprojectpoint).
- **Envelope AABB cache & viewport-culled signage** — `World.#drawOrderCache`
  now stores each envelope's precomputed AABB (`polygonBounds` /
  `aabbInView` in `ts/world/worldViewCulling.ts`) so the asphalt cull is an
  O(1) box test, and every `WorldSignageRenderer.draw*` method skips off-screen
  placements via `pointInView`. See
  [Viewport § Viewport Culling](Viewport.md#viewport-culling-getvisiblebounds).

---

## Time-sliced world generation (`ts/world/generation/`)

Large OSM imports generate tens of thousands of segments/buildings. Running the
pipeline synchronously froze the tab and tripped the browser's "page
unresponsive" dialog. Generation is now **cooperatively time-sliced**: the heavy
loops are generators that `yield` a local `[0, 1]` progress fraction, driven by a
small runner in `generationProgress.ts`.

```typescript
interface GenerationProgress {
  stage: 'roads' | 'buildings' | 'trees';
  label: string;
  fraction: number; // overall [0, 1]
}

// Pump a progress-yielding generator, returning control to the browser
// (setTimeout 0) whenever a slice exceeds ~budgetMs, and reporting each yielded
// fraction. Returns the generator's return value.
async function runChunkedGenerator<T>(
  gen: Generator<number, T>,
  onLocalProgress: (f: number) => void,
  budgetMs = 12,
): Promise<T>;

function drainGenerator<T>(gen: Generator<unknown, T>): T; // run to completion (sync)
function yieldToBrowser(): Promise<void>; // resolve on next macrotask
```

`WorldGenerator.generateAsync(world, { roads, buildings, trees, onProgress })`
splits `[0, 1]` evenly across the active stages and drives each stage's
generator through `runChunkedGenerator`. `World.generateAsync(...)` wraps it and
clears the draw-order cache afterwards. The synchronous `WorldGenerator.generate`
/ `generateRoads` / `generateBuildings` / `generateTrees` remain (they now
`drainGenerator` the same generators), so tests and non-UI callers are unchanged
and produce **identical** output.

### Grid-accelerated chunked union (`unionGen`, `ts/world/generation/chunkedUnion.ts`)

`Polygon.union` breaks overlapping polygon pairs with an **O(n²)** all-pairs
bounding-box scan and runs with no yields — the dominant "finding places" freeze
on both road and building generation. `unionGen(polygons)` is a generation-local
generator that produces the **same segment set and order** as `Polygon.union`
but:

- replaces the O(n²) pair scan with an `OwnerGrid` lookup (each polygon queries
  only nearby candidates — near-linear), and
- yields a `[0, 1]` fraction across its two phases (break, then interior-segment
  cull) so the union no longer blocks.

Order preservation: candidate polygons are visited in ascending index order
(replicating `Polygon.multiBreak`'s `i < j` pairing), and the interior test
discards a segment iff some polygon contains its midpoint — identical to the
linear scan, the grid just narrows the set of polygons that can.

### Grid-indexed building footprint filter (`ts/world/generation/buildingGenerator.ts`)

Building de-overlap kept a base iff no earlier-kept base overlapped it (or sat
within `spacing`) — an **O(n²)** scan that dominated the "placing buildings"
step. It is now a **forward-greedy filter over an `OwnerGrid`** of kept bases:
each candidate tests only nearby keepers (query radius covers `maxExtent * 2 +
spacing`). This yields the **identical** survivor set and order (verified by a
non-overlap/spacing invariant test in `tests/unit/world/generation/`), turning
O(n²) into near-linear work.

### Chunked OSM parse (`Osm.parseRoadsChunked`)

`Osm.parseRoads` is a generator (`parseRoadsChunked`) drained by a thin
synchronous wrapper. Every O(map-size) loop yields: a single-pass partition of
`data.elements` into nodes/ways (bounds computed inline — no double `.filter()`
or `Math.min(...)` spread), node→Point conversion, the marking-kind and
ref-count passes, the way→Segment loop, and marking assembly. Only native
`JSON.parse` (in `WorldEditor.parseOsmData`, before the generator) stays
synchronous.

### Draw-order cache invalidation

`World.#getDrawOrderedEnvelopes` caches the tier-sorted envelope list. It is
keyed by the world's graph revision **and** `this.envelopes.length`: async
generation repopulates the envelopes array without a graph change, so a
revision-only key would keep serving the pre-generation (empty) set and leave
imported roads unfilled until the next graph change.

---

## OSM Importer (`ts/math/osm-importer/osm.ts`)

Converts OpenStreetMap JSON data (from Overpass API) into the project's Point/Segment format for creating real-world road networks.

```typescript
interface OsmData {
  elements: (OsmNodeElement | OsmWayElement)[];
}

interface OsmNodeElement {
  type: 'node';
  id: number;
  lat: number;
  lon: number;
  tags?: Record<string, string>; // Present only with `out body;` output
  //   highway=traffic_signals | crossing | stop | give_way → a road marking;
  //   traffic_signals may add direction / traffic_signals:direction
}

interface OsmWayElement {
  type: 'way';
  id: number;
  nodes: number[]; // Array of node IDs forming the road
  tags: {
    oneway?: string; // "yes", "no", "-1" (reverse one-way)
    lanes?: string; // Total lane count (string, parsed to int)
    junction?: string; // "roundabout" → implies one-way
    highway?: string; // Road classification (motorway, primary, residential, …)
    name?: string; // Road name (rendered as label on the map)
    'name:en'?: string; // English name fallback
    surface?: string; // Surface material (asphalt, paving_stones, …)
    maxspeed?: string; // Speed limit (parsed to number, km/h)
    'maxspeed:type'?: string; // Speed-limit source (e.g. "IL:trunk")
    ref?: string; // Road reference number (e.g. "A1")
    destination?: string; // Exit destination text
    'destination:ref'?: string; // Exit destination ref
    bridge?: string; // "yes" → bridge
    layer?: string; // Elevation layer (parsed to int)
    lane_markings?: string; // "no" → skip lane markings
    [key: string]: string; // Allow other unspecified tags
  };
}

/**
 * Placement for a road marking from a tagged OSM node
 * (highway=traffic_signals | crossing | stop | give_way). Plain math
 * primitives so this (math-layer) module never imports the world-layer
 * marking classes; the editor builds the Light/Crossing/Stop/Yield.
 */
interface OsmMarkingPlacement {
  center: Point; // Placed position (approach stop line, or the node)
  directionVector: Point; // Canonical travel direction at that point
  width: number; // Strip width across the road
  height?: number; // Strip length along the road (crossing/stop/yield only)
}

class Osm {
  // Synchronous — drains parseRoadsChunked to completion (tests, non-UI callers)
  static parseRoads(data: OsmData): {
    points: Point[];
    segments: Segment[];
    lights: OsmMarkingPlacement[]; // highway=traffic_signals
    crossings: OsmMarkingPlacement[]; // highway=crossing (zebra)
    stops: OsmMarkingPlacement[]; // highway=stop
    yields: OsmMarkingPlacement[]; // highway=give_way
  };

  // Time-sliced generator (same result) — yields [0, 1] progress at loop
  // boundaries so large imports stay responsive. See "Time-sliced world
  // generation". Driven by the World Editor via runChunkedGenerator.
  static *parseRoadsChunked(data: OsmData): Generator<number, ParsedRoads>;
}
```

### Conversion Process

```
1. PARTITION ELEMENTS (single pass, chunked)
   One loop over data.elements → nodes[] and ways[],
   computing lat/lon bounds inline (no double .filter or Math.min spread)

2. BOUNDS → SCALE
   deltaLat = maxLat - minLat;  deltaLon = maxLon - minLon
   height = deltaLat * METERS_PER_DEGREE_LATITUDE * WORLD_PIXELS_PER_METER
   // 1° latitude ≈ 111km, WORLD_PIXELS_PER_METER = 14
   // 14px = 1m, so a 100px two-lane road is ≈7.1m
   ar = deltaLon / deltaLat (aspect ratio)
   width = height * ar * cos(avgLatitude)
   // Cosine correction for longitude distance at latitude

3. CONVERT COORDINATES
   For each node:
     x = invLerp(minLon, maxLon, node.lon) * width
     y = invLerp(maxLat, minLat, node.lat) * height
     // Note: Y inverted (north = top = low Y)

4. PARSE WAYS (roads)
   For each way element:
     Connect consecutive nodes as Segments
     Detect one-way: tags.oneway === 'yes' OR '-1' OR tags.lanes === '1'
       OR tags.junction === 'roundabout'
     Reverse one-ways (oneway='-1'): swap p1/p2 per-segment so direction
       matches traffic flow; set oneWay = true
     Parse metadata: highway, name, name:en, surface, maxspeed, maxspeed:type,
       ref, destination, destination:ref, bridge, layer, lane_markings,
       junction (roundabout)
     maxspeed:type inference: if maxspeed absent but maxspeed:type present,
       look up MAXSPEED_TYPE_DEFAULTS (e.g. 'IL:trunk' → 90, 'IL:urban' → 50)
     Lane count: explicit lanes tag → use it; otherwise default by highway type:
       motorway/trunk → 4, motorway_link/trunk_link → 2,
       primary/secondary/tertiary/residential/unclassified → 2,
       primary_link/secondary_link/tertiary_link → 1,
       service/living_street/track → 1, unknown → oneWay ? 1 : 2
     Store metadata on Segment (highwayType, name, lanes, surface, maxSpeed,
       ref, destination, destinationRef, bridge, layer, laneMarkings,
       roundabout, nameEn, maxspeedType, parkingLeft, parkingRight)

6. CENTER RESULT
   Offset all points so the centroid is at (0, 0)

7. EXTRACT NODE MARKINGS (nodes tagged highway=traffic_signals|crossing|stop|
   give_way)
   Requires `out body;` for nodes (NOT `out skel;`) so node tags survive.
   All are nodes lying on the highway ways — no extra query needed.
   For every tagged node, gather road neighbours (prev/next in each incident
     way) with a one-way APPROACH flag.
   LIGHTS (signal heads facing oncoming traffic) — placed on the approach arm
     at the stop line by `placeApproachMarking`, facing resolved in order:
       1. direction / traffic_signals:direction tag (forward→approach from prev,
          backward→from next) — authoritative
       2. radial — cluster signals within SIGNAL_CLUSTER_RADIUS_PX = 400; arm =
          approach neighbour pointing most OUTWARD from the junction centroid
       3. throughAxis — straight-through road, drawn at the node (isolated)
       Then slide UPSTREAM along the centreline (min(width, span/2)) so the light
     stays centred on the road width; the STORED `directionVector` is negated
     from the upstream slide direction so it holds the canonical travel
     direction (into the junction) — the slide geometry itself is unaffected.
   CROSSINGS (symmetric zebra) — oriented across the road via throughAxis at the
     node; width = full road.
   STOPS / YIELDS (directional text) — approachFacingDir finds the upstream
     (oncoming) direction: direction tag → single one-way approach neighbour →
     two-way faces away from the junction (highest-degree neighbour) →
     throughAxis fallback; the placement negates it so `directionVector` holds
     the canonical travel direction (into the junction), matching what
     Stop/Yield draw() expects (identical to a hand-placed marking); width =
     half road. osm.ts emits ONE seed per node; the seed is expanded PER
     APPROACH LANE downstream in the world layer (expandDirectionalMarking +
     laneGuidesForSegment), one-way → all lanes, two-way → the driver's-right
     (approaching) lanes only; every per-lane marking keeps the same travel
     direction as the seed. Not one marking per node.
   PARKING (parking:* WAY-side attribute, NOT a node, NOT a marking) —
     hasParkingSide() reads parking:right*/parking:left*/parking:both* (and
     legacy parking:lane:*) on each way (value no/none = absent) and records
     parkingLeft/parkingRight on the SEGMENT metadata (reverse one-ways swap the
     sides). During road generation these flags widen the collision/asphalt
     envelope (see getSegmentEnvelopeGeometry + Envelope lateralOffset) so the
     road border sits AFTER the parking lane; the lane line and bay ticks are
     drawn from the metadata (parkingLaneLines, ts/world/parkingLaneLines.ts). No parking markings are emitted.
   → returns lights / crossings / stops / yields; the editor builds
     the markings
```

### Real-World Scale

The OSM importer uses the shared project scale from `ts/math/worldUnits.ts`:

```typescript
const WORLD_PIXELS_PER_METER = 14;
const METERS_PER_DEGREE_LATITUDE = 111000;
const LANE_WIDTH_PX = 50; // pixels per lane — drives per-segment road width
```

That gives:

| Real distance | World distance |
| ------------- | -------------- |
| 1m            | 14px           |
| 3.5m lane     | 49px           |
| 7m road       | 98px           |
| 10m           | 140px          |
| 100m          | 1400px         |
| 1km           | 14000px        |

This makes the existing `100px` road envelope close to a real two-lane urban
road rather than a wide `10m` road. Longitude still needs the cosine correction
because one degree of longitude is shorter away from the equator:

```
width = height * (deltaLon / deltaLat) * cos(avgLatitude)
```

`LANE_WIDTH_PX = 50` matches the real-world lane width (~3.57m at 14px/m). The
OSM importer stores a `lanes` count on each `Segment`; `WorldGenerator` then
sizes each road envelope as `lanes * LANE_WIDTH_PX`, so a 4-lane motorway
renders at 200px and a 1-lane service road at 50px. Hand-drawn segments without
metadata default to 2 lanes (100px), preserving the original look.

### Example Workflow

1. Go to [Overpass Turbo](https://overpass-turbo.eu/)
2. Query roads in an area (e.g., `way["highway"~"primary|secondary|tertiary"]`)
3. Export as JSON
4. Save to the `saves/` directory (the repository includes
   `tel-aviv-osm-data.json` as a repeatable example)
5. In World Editor: load the JSON file → OSM importer creates the graph
6. World generates roads from the graph automatically

---

## Math Rendering (`ts/rendering/`)

The `draw` methods were extracted from math primitives into standalone renderer
functions in `ts/rendering/`. This keeps `Point`, `Segment`, `Polygon`, and
`Envelope` as pure data structures with no dependency on Canvas 2D APIs.

### `drawPoint` (`pointRenderer.ts`)

```typescript
interface PointDrawOptions {
  size?: number; // Circle radius (default: 18)
  color?: string; // Fill color (default: 'black')
  outline?: boolean; // Draw yellow border ring
  fill?: boolean; // Fill the circle yellow
}

function drawPoint(
  ctx: CanvasRenderingContext2D,
  point: Point,
  options?: PointDrawOptions,
): void;
```

### `drawSegment` (`segmentRenderer.ts`)

```typescript
interface SegmentDrawOptions {
  width?: number; // Line width (default: 2)
  color?: string; // Stroke color (default: 'black')
  dash?: number[]; // Dash pattern (e.g., [10, 10] for lane markings)
  cap?: CanvasLineCap; // Line cap style ('round', 'butt', 'square')
}

function drawSegment(
  ctx: CanvasRenderingContext2D,
  segment: Segment,
  options?: SegmentDrawOptions,
): void;
```

### `drawPolygon` (`polygonRenderer.ts`)

```typescript
interface PolygonDrawOptions {
  stroke?: string; // Border color (default: 'blue')
  lineWidth?: number; // Border width (default: 2)
  fill?: string; // Fill color (default: 'rgba(0,0,255,0.3)')
  join?: CanvasLineJoin; // Corner join style (default: 'miter')
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  polygon: Polygon,
  options?: PolygonDrawOptions,
): void;
```

### `drawEnvelope` (`envelopeRenderer.ts`)

```typescript
function drawEnvelope(
  ctx: CanvasRenderingContext2D,
  envelope: Envelope,
  options?: PolygonDrawOptions,
): void;
```

Delegates to `drawPolygon(ctx, envelope.polygon, options)`.

### Saved Examples

| File                     | Area          |
| ------------------------ | ------------- |
| `tel-aviv-osm-data.json` | Tel Aviv area |
