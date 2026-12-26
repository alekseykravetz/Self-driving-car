# OpenStreetMap Import

This guide explains how to download road and building data from Overpass Turbo
and import it into the world editor at `html/world.html`.

## 1. Open Overpass Turbo

Open [overpass-turbo.eu](https://overpass-turbo.eu/) and move the map to the
area to import. Keep the selected bounding box reasonably small: large city
areas produce much more JSON and take longer to parse and generate.

## 2. Run the project filter

Paste this Overpass QL query into the editor. The same query is available from
the world's **Copy Filter** button.

```overpass
[out:json];
(
  way["highway"]
  ["highway" !~"pedestrian|footway|cycleway|path|service|corridor|track|steps|raceway|bridleway|proposed|construction|elevator|bus_guideway|no"]
  ["access" !~"private"]
  ({{bbox}});
  way["building"]({{bbox}});
);
out body;
>;
out body;
```

The query includes:

- Drivable road ways, excluding pedestrian paths, cycleways, private roads,
  construction features, and other non-drivable highway types.
- Building ways, so the importer can use real building footprints.
- The recursive `>; out body;` step, which includes the coordinates and tags
  for referenced nodes. Do not replace the final `out body;` with `out skel;`:
  node tags are needed for traffic lights, crossings, stops, and give-ways.

## 3. Export the raw data

1. Click **Run** in Overpass Turbo.
2. Click **Export**.
3. Choose **Copy raw OSM data**, or save the raw response as a `.json` file.

The result must be a standard Overpass JSON object containing an `elements`
array. Do not copy the map image, GeoJSON, CSV, or XML export.

## 4. Import into the world editor

1. Open `html/world.html`.
2. Click the world's name (top left), then **Import from OpenStreetMap**.
3. Paste the raw JSON into **Paste OSM Data**.
4. Click **Import Roads**.

The editor parses roads and OSM metadata, imports tagged road markings, fits
the viewport to the imported map, and generates road geometry. Building
footprints from the query are preserved as OSM buildings instead of being
replaced by procedural buildings. Large imports run in stages and display a
progress overlay.

## Importing a whole city into the store

A city is too large to paste into the editor. `scripts/import-city.mjs` does all
of the above for one city of Israel, with the same code (`applyOsmGen` in
`ts/world/osmImport.ts`), and writes `store/world/<File_name>.world`:

```bash
npm run rebuild
npm run import:city -- "קריית גת" Kiryat_Gat_city
npm run store:manifest
```

- The first argument is the name of the city in OpenStreetMap, in any of its
  languages. `--data <file.json>` keeps the answer of the server in a file, and
  reads it from there the next time.
- The map holds the buildings inside the municipal border and the roads up to
  1.5 km outside it. Cut at the border itself, most ways out end in the middle
  of an interchange, and a whole city queues for the one that is left.
- The script puts a Start on a main street near the middle, for the training
  pages.
- Before it saves the world it runs the whole Rush Hour in it (a minute for a
  town, much longer for a large city). It refuses a city without exits, one
  where the traffic stands still for good, and one where the junction rules lock
  in more than one car in a thousand. A long jam that keeps moving is no reason.
  `--no-check` skips this.
- What OpenStreetMap does not know is missing: in Hadera, for example, only 153
  buildings are drawn (December 2026), so hardly anybody drives there.

## Included example

[`saves/tel-aviv-osm-data.json`](../saves/tel-aviv-osm-data.json) is a raw
Overpass export covering a Tel Aviv area. It can be pasted directly into the
import panel for a repeatable local example.

## Troubleshooting

| Problem                               | Check                                                                                        |
| ------------------------------------- | -------------------------------------------------------------------------------------------- |
| Import reports invalid JSON           | Export the raw JSON again and remove any surrounding prose or Markdown fences.               |
| Roads appear without traffic markings | The response likely used `out skel;`, which removes node tags. Use the complete query above. |
| Buildings are missing                 | Confirm the `way["building"]({{bbox}});` clause and the trailing node recursion are present. |
| The browser becomes slow              | Reduce the Overpass bounding box and import the area in smaller sections.                    |

OpenStreetMap data is provided under the [ODbL](https://www.openstreetmap.org/copyright).
Follow the attribution requirements when distributing imported data or maps.

---

## Reference notes

Detailed notes that used to live in `AGENTS.md`. `AGENTS.md` keeps the rule each one supports as one line; the reasoning, the names and the history are here.

### Segment OSM metadata

`Segment` carries optional `highwayType`, `name`, `lanes`, `surface`, `maxSpeed`, `ref`, `destination`, `destinationRef`, `bridge`, `layer`, `laneMarkings`, `roundabout`, `nameEn`, `nameHe`, `nameAr`, `nameRu`, `maxspeedType` fields (5th constructor arg, a metadata object). Populated by `Osm.parseRoads()` (localized names from `name:en`/`name:he`/`name:ar`/`name:ru` tags), preserved by `Graph.load()` (restored after endpoint reconstruction), written by `Segment.toJSON()` and included in `Graph.hash()`. All four — plus the constructor copy — are driven by ONE list, `SEGMENT_METADATA_KINDS` in `ts/math/primitives/segment.ts` (key → `'string' | 'number' | 'boolean'`; `SEGMENT_METADATA_KEYS` is its key list): to add a field, declare it on `SegmentRoadMetadata`, on `Segment` and in that list — the build fails until the three agree. The hash folds by kind: strings per char behind their length, each number as its own term, booleans two bits each (unset / false / true) in boolean-only flag words together with `oneWay`/`separated` — never pack a numeric field into a flag word, a negative `layer` sign-extended over the flags above it. An unset field hashes differently from its default. All fields are `undefined` for hand-drawn segments and legacy worlds — road generation defaults to 2 lanes (`world.roadWidth = 100` behavior preserved). `Envelope` exposes a public `get skeleton()` getter so the renderer can read the segment's `highwayType` for per-type fill colors. `oneway: "-1"` (reverse one-way) sets `oneWay=true` AND swaps p1/p2 per-segment so the direction matches traffic flow. `junction=roundabout` implies one-way and stores `roundabout: true`. `maxspeed:type` infers `maxSpeed` from a `MAXSPEED_TYPE_DEFAULTS` lookup table (in `osm.ts`) when the explicit `maxspeed` tag is absent. `*_link` highway types (`motorway_link`, `trunk_link`, `primary_link`, `secondary_link`, `tertiary_link`) are mapped to their parent type's tier rank, fill color, and default lane count (motorway/trunk links → 2, primary/secondary/tertiary links → 1). `unclassified` defaults to 2 lanes and `#BBB` fill.

### OSM node-marking import

`Osm.parseRoads()` also returns four placement arrays — `lights`, `crossings`, `stops`, `yields` (each `OsmMarkingPlacement[]` = `{ center, directionVector, width, height? }` — plain math primitives, so the math layer never imports the world-layer marking classes). Built from nodes tagged `highway=traffic_signals` / `crossing` / `stop` / `give_way` respectively; requires the Overpass filter to end with `out body;` for nodes (NOT `out skel;`, which strips node tags). These are all nodes ON the highway ways, so no query change is needed beyond `out body;`. `WorldEditor.parseOsmData()` constructs a `Light`/`Crossing`/`Stop`/`Yield` per placement, `setAnchor`s each, and pushes onto `world.markings` **in place** (the `TrafficLights` holds that array reference and reads the lights from it — do NOT reassign `world.markings`). `markingLoader` already handles all four types for save/load. **Lights** are signal HEADS facing oncoming traffic, so they use `placeApproachMarking()` (in `osm.ts`), which resolves facing in priority order: (1) `directedApproach` — the node's `direction` / `traffic_signals:direction` tag (`forward`=approaches from prev node, `backward`=from next), authoritative when present; (2) radial — signals within `SIGNAL_CLUSTER_RADIUS_PX` (400 world-px ≈ 28 m) form one junction and the approach arm is the approach-side neighbour pointing most OUTWARD from the centroid; (3) `throughAxis` — the straight-through road, drawn at the node (isolated signal), turned with the traffic of a one-way road. When an arm is chosen the light slides UPSTREAM along the road centreline (`center + dir * min(halfWidth, span/2)`) to the stop line, staying centred on the road width; the **stored** `directionVector` is the canonical travel direction (into the junction) — the negation of the upstream slide direction. Approach sides come from one-way travel (two-way → both sides; reverse one-way swaps sides). **Stops/give-ways** are DIRECTIONAL painted markings (the "STOP"/"YIELD" text must read for the approaching driver), so they orient via `approachFacingDir()` (in `osm.ts`): (1) the node's `direction` tag; (2) the single one-way approach neighbour (upstream side); (3) two-way roads face AWAY from the junction — the driver approaches the higher-`degree` (more-connected) neighbour, so the sign faces the neighbour most opposite to it (`degree` comes from `nodeRefCount`, how many way-endpoints reference each node); (4) `throughAxis` fallback for mid-block/ambiguous. `approachFacingDir()` returns the vector pointing back toward oncoming traffic, but the stop/yield placement **negates** it so the emitted `directionVector` holds the canonical travel direction (into the junction), matching what `Stop`/`Yield` `draw()` expects (the shared draw rotates via `drawRotationFromDirection(directionVector)`; a hand-placed marking's `directionVector` is likewise its lane guide's true travel direction, so the negation makes an OSM-imported sign render identically to a hand-placed one). **Per-lane stop/yield expansion:** `osm.ts` emits ONE stop/give-way seed per node, but a single centred marking can only face one travel direction, so `WorldEditor.parseOsmData()` expands each seed into one marking PER APPROACH LANE via `expandDirectionalMarking()` (`ts/world/osmDirectionalMarkings.ts`) — it picks the approach segment as the incident road whose AXIS is most collinear with the seed direction (`max |dot(segDir, seed)|`; selecting by axis rather than which endpoint is up/downstream keeps the marking on the approach road even where it bends or dead-ends into the junction), builds that segment's per-lane guides with `laneGuidesForSegment()` (extracted from `wgGenerateLaneGuides`, exported from `worldGenerator.ts`), and keeps the approaching lanes: two-way → only lanes on the driver's RIGHT of the road centre (`dot(laneCenter−node, right) > 0` where `right = (−seed.y, seed.x)` is the driver's right under Israel's right-hand traffic), one-way → ALL lanes (all flow into the junction). Every emitted marking keeps the same travel direction as the seed (the seed already stores the canonical travel direction into the junction) so the painted text reads for the approaching driver. Size = `OSM_STOP_YIELD_SIZE_PX` (=`LANE_WIDTH_PX`). A node with no incident approach segment falls back to the single centred seed. `STOP_LINE_SETBACK_PX` (default 0) optionally nudges the marking upstream (against travel). **Crossings** are symmetric zebra lines, oriented across the road via `throughAxis` and drawn at the node. Widths: crossing = full road (`lanes * LANE_WIDTH_PX`), stop/yield = half. Tunables: `SIGNAL_CLUSTER_RADIUS_PX` and the upstream offset (road half-width). **Parking** is imported differently — it is a WAY-side attribute, not a node, AND it is a road-geometry property, not a marking: `hasParkingSide()` reads `parking:right*` / `parking:left*` / `parking:both*` (and legacy `parking:lane:*`; value `no`/`none` = absent) per way and records `parkingLeft` / `parkingRight` on the `Segment` metadata (reverse one-ways swap the sides). During road generation these flags bake a parking LANE into the collision/asphalt envelope (see "Per-segment road width"), so the road border sits AFTER the parking and training cars don't crash on it. The white "P" glyphs are drawn from the segment metadata by `World.#drawParkingLanes()` (spaced along the parking-lane centre), NOT as standalone `Parking` markings. The manual `ParkingEditor` remains a legacy single-spot tool (one `roadWidth/2` square on a lane guide) and does NOT widen the envelope.

### OSM building-footprint import + `buildingSource`

When the Overpass export contains `building=*` ways, imported worlds use the REAL footprints instead of the procedural road-frontage boxes. `Osm.parseRoadsChunked` emits `OsmBuildingFootprint { points: Point[]; height?: number; houseNumber?: string }` primitives on `ParsedRoads.buildings` (math-layer isolation — NO `Building` import; the caller constructs `Building`). Only closed rings are kept (first node == last, or ≥3 distinct points); `height` is derived in world px from the `height` tag (metres→px) or `building:levels`×per-level constant, else a footprint-area estimate (`estimateBuildingHeightPx`, clamped to 1–8 levels with a deterministic ±1-level jitter). `houseNumber` (trimmed `addr:housenumber`) is drawn centred on the roof by `Building.draw()` only when zoomed in past `HOUSE_NUMBER_MAX_ZOOM = 6`, and serialized as `n`. Trees extrude per-instance to `tree.height` (type-aware `TREE_HEIGHT_RATIO` × scaled canopy size — classic 1.25, conifer 1.9, cluster 1.0; no fixed `EXTRUDE_TREE_HEIGHT_PX`). The Overpass filter (`OSM_FILTER` in `worldEditorOsmImport.ts`, copied by the panel's **Copy Filter** button) now unions `way["building"]({{bbox}})` and ends with `>; out body;` recursion so footprint node coords are present; parsing tolerates exports with no building ways. `World.buildingSource: 'osm' | 'generated'` (default `'generated'`, in `ts/world/types.ts` as `BuildingSource`) is serialized additively in the world save (absent → `'generated'` on load). `WorldEditorOsmImporter.parse()` sets `world.buildings` from the footprints and `buildingSource = 'osm'` when any exist. ALL building-generation entry points (`World.generate`, `World.generateAsync`, `WorldGenerator.generateBuildings`, editor ♻️ Regenerate-items / auto-regen) MUST skip building generation when `buildingSource === 'osm'` (roads/trees still regenerate) so road edits never wipe real footprints. Buildings stay decorative (no collision). Multipolygon `relation[building]` holes and `building:part` are out of v1 scope.

### Per-segment road width

`LANE_WIDTH_PX = 50` (in `ts/math/worldUnits.ts`) drives per-segment road width: `getSegmentRoadWidth(segment) = (segment.lanes ?? 2) * LANE_WIDTH_PX`. `WorldGenerator.generateRoads`, `wgGenerateLaneGuides`, and `wgGenerateBuildings` all use the per-segment width instead of the uniform `world.roadWidth`. At 14px/m, 50px ≈ 3.57m per lane (real-world lane width). Multi-lane roads (3+ lanes) draw N-1 internal lane dividers in `World.#drawMultiLaneDividers`; 1-2 lane roads use the original `#drawSimpleLaneMarkings` logic. **Parking lanes:** `getSegmentEnvelopeGeometry(seg)` (in `worldGenerator.ts`) returns `{ width, offset }` for the collision/asphalt envelope: each `parkingLeft`/`parkingRight` flag adds one `PARKING_LANE_WIDTH_PX` (=`LANE_WIDTH_PX/2`) to the band. Because `Envelope` is symmetric, one-sided parking is represented by widening the band AND shifting it via the new `Envelope` `lateralOffset` param (right-only → `+P/2`, left-only → `−P/2`, both → `0`), so the driving lanes stay put (lane guides still use `segment.lanes`) and the border lands past the parking lane. `Envelope`'s `lateralOffset` shifts only the generated polygon — `env.skeleton` still points at the real segment so the renderer's `skeleton.highwayType`/`.bridge`/tier-rank reads are unaffected. `wgGenerateBuildings` also uses the widened width so buildings don't overlap the parking lane.

### Per-lane lane guides

`wgGenerateLaneGuides` generates one guide per lane at each lane center, replacing the half-width envelope union which placed guides at ±¼-road-width (only correct for 2-lane roads). Canonical direction convention: `directionVector()` is the lane's true travel direction, and cars face ALONG it via `carAngleFromDirection()` (`ts/math/direction.ts`): on two-way roads traffic keeps right (the left half of the lanes points p2→p1, the right half p1→p2; an odd lane goes to p1→p2); one-way roads have ALL lanes pointing p1→p2 (with traffic). The SINGLE source of the convention is `ts/math/direction.ts` — `carAngleFromDirection(dir)` (car heading facing ALONG `dir`) and `drawRotationFromDirection(dir)` (canvas rotation for an up-facing sprite/text facing ALONG `dir`). Every consumer (spawn sites, `Start`/`Stop`/`Yield` 2D draws, OSM emission) uses `directionVector` as the true travel direction with NO 180° flips. The **3D camera** (`ts/camera/camera.ts`) likewise consumes `m.directionVector` directly for stop/yield road text (letters stand upright ALONG travel — no flip); cars/crossings/lane markings there are orientation-symmetric or driven by the migrated car `angle`, so the 3D view matches the top-view.
