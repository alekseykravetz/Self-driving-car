import { Graph } from '../math/graph/graph.js';
import type { Envelope } from '../math/primitives/envelope.js';
import type { Segment } from '../math/primitives/segment.js';
import { Point } from '../math/primitives/point.js';
import { Building } from './items/building.js';
import type { TreePrototype, TreeInstance } from './items/tree.js';
import {
  Tree,
  buildTreePrototypes,
  DEFAULT_TREE_SEED,
  DEFAULT_TREE_PROTOTYPE_COUNT,
} from './items/tree.js';
import { loadMarking } from './markings/markingLoader.js';
import type { WorldFileInfo } from './worldSchema.js';
import { WORLD_SCHEMA_VERSION } from './worldSchema.js';
import type { Marking } from './markings/marking.js';
import { Start } from './markings/start.js';
import { Corridor } from './corridor.js';
import { TrafficLights } from './traffic/trafficLights.js';
import { turnMisplacedLights } from './traffic/turnMisplacedLights.js';
import { WorldGenerator } from './generation/worldGenerator.js';
import {
  drainGenerator,
  type GenerationProgressCallback,
} from './generation/generationProgress.js';
import type {
  IWorld,
  StaticGeometry,
  StaticGeometryKind,
  WorldDrawOptions,
  WorldDecoration,
  WorldLayerVisibility,
} from './types.js';
import { DEFAULT_LAYER_VISIBILITY, type BuildingSource } from './types.js';
import { lerp, mulberry32, dot, subtract, normalize } from '../math/utils.js';
import { toXY } from '../math/serialization.js';
import { drawEnvelope } from '../rendering/envelopeRenderer.js';
import { drawSegment } from '../rendering/segmentRenderer.js';
import { WorldSignageRenderer } from './worldSignageRenderer.js';
import { ParkingLaneCache } from './parkingLaneLines.js';
import { WorldRoadMarkingsRenderer } from './worldRoadMarkingsRenderer.js';
import { WorldBridgeRenderer } from './worldBridgeRenderer.js';
import { WorldItemsRenderer } from './worldItemsRenderer.js';
import { sortEnvelopesByTier } from './roadTiers.js';
import { getRoadFillColor } from '../math/roadTypes.js';
import {
  pointInView,
  polygonBounds,
  WORLD_CULL_MARGIN_PX,
} from './worldViewCulling.js';
import { StaticIndex, type Box } from '../math/staticIndex.js';
import type { VisibleWorldRect } from '../math/primitives/rect.js';
import { drawCar } from '../car/rendering/carRenderer.js';

const segmentBox = (seg: Segment, out: Box): void => {
  out.minX = Math.min(seg.p1.x, seg.p2.x);
  out.minY = Math.min(seg.p1.y, seg.p2.y);
  out.maxX = Math.max(seg.p1.x, seg.p2.x);
  out.maxY = Math.max(seg.p1.y, seg.p2.y);
};

/**
 * The box each kind of static geometry is indexed by. It must contain
 * everything a consumer tests the item by: a query is a superset filter, the
 * consumer's own exact test stays.
 */
const STATIC_BOX: {
  [K in StaticGeometryKind]: (item: StaticGeometry[K], out: Box) => void;
} = {
  roadBorders: segmentBox,
  segments: segmentBox,
  // The polygon, plus the skeleton the 3D camera measures its distance to (a
  // parking lane shifts the polygon sideways, not the skeleton).
  envelopes: (env, out) => {
    const b = polygonBounds(env.polygon);
    const s = env.skeleton;
    out.minX = Math.min(b.minX, s.p1.x, s.p2.x);
    out.minY = Math.min(b.minY, s.p1.y, s.p2.y);
    out.maxX = Math.max(b.maxX, s.p1.x, s.p2.x);
    out.maxY = Math.max(b.maxY, s.p1.y, s.p2.y);
  },
  // The circle around the centroid that holds the whole footprint.
  buildings: (b, out) => {
    out.minX = b.center.x - b.boundingRadius;
    out.minY = b.center.y - b.boundingRadius;
    out.maxX = b.center.x + b.boundingRadius;
    out.maxY = b.center.y + b.boundingRadius;
  },
  // The canopy outline, and the `size` circle the camera rejects trees by.
  trees: (t, out) => {
    const b = polygonBounds(t.base);
    out.minX = Math.min(b.minX, t.center.x - t.size);
    out.minY = Math.min(b.minY, t.center.y - t.size);
    out.maxX = Math.max(b.maxX, t.center.x + t.size);
    out.maxY = Math.max(b.maxY, t.center.y + t.size);
  },
};

/** One kind's index and what its source looked like when it was built. */
interface StaticLayer {
  source: readonly unknown[];
  count: number;
  first: unknown;
  last: unknown;
  revision: number;
  index: StaticIndex<unknown>;
}

/** Optional legacy/versioned fields a saved world may carry that are not part
 * of the live {@link World} shape. All optional, so a `World` is assignable. */
interface LegacyWorldInfo {
  corridors?: Corridor[];
  corridor?: Corridor | null;
  decoration?: WorldDecoration;
  version?: number;
  buildingSource?: BuildingSource;
}

/**
 * Upgrade steps for saved worlds, oldest first. A step runs on the freshly
 * loaded world when the file's version is below `toVersion`. To change the
 * saved format: bump `WORLD_SCHEMA_VERSION` and append a step here — never
 * edit an existing one (old files still need it).
 */
const WORLD_MIGRATIONS: { toVersion: number; apply(world: World): void }[] = [
  {
    // Before v3, a marking's directionVector was stored opposite to the
    // canonical travel direction: negate it and recompute anchor.flipped so
    // reanchoring reproduces the corrected direction.
    toVersion: 3,
    apply(world) {
      for (const m of world.markings) {
        m.directionVector = new Point(
          -m.directionVector.x,
          -m.directionVector.y,
        );
        if (m.anchor) {
          const segDir = normalize(subtract(m.anchor.p2, m.anchor.p1));
          m.anchor.flipped = dot(m.directionVector, segDir) < 0;
        }
      }
    },
  },
  {
    // Before v4, an import could store a single light on a one-way road
    // against its traffic: turn it, or it would never be lit.
    toVersion: 4,
    apply: (world) => turnMisplacedLights(world.graph, world.markings),
  },
];

/** Reconstructs corridors from a saved world, accepting both the new
 * `corridors` array and the legacy single `corridor` field.
 * @internal Exported for testing only. */
export function loadWorldCorridors(info: World): Corridor[] {
  const legacy = info as LegacyWorldInfo;
  if (legacy.corridors) {
    return legacy.corridors.map((c) => Corridor.load(c));
  }
  if (legacy.corridor) {
    return [Corridor.load(legacy.corridor)];
  }
  return [];
}

/** Rebuilds a Tree from a compact v2 instance bound to the world's prototypes.
 * @internal Exported for testing only. */
export function loadTreeInstance(inst: TreeInstance, world: World): Tree {
  const p = inst.p ?? 0;
  const prototype = world.treePrototypes[p] ?? world.treePrototypes[0];
  return new Tree(
    new Point(inst.x, inst.y),
    world.treeSize,
    prototype,
    p,
    inst.t ?? 0,
    inst.s ?? 1,
  );
}

export class World implements IWorld {
  // Schema version of a live instance. Marks an already-loaded World as
  // canonical (v3) so re-loading one via World.load() does not re-run the
  // legacy marking-direction migration (which would flip every marking 180°).
  readonly version = WORLD_SCHEMA_VERSION;
  graph: Graph;
  roadWidth: number;
  roadRoundness: number;
  buildingWidth: number;
  buildingMinLength: number;
  spacing: number;
  treeSize: number;

  // Tree decoration: a reproducible prototype set (seed + count) referenced by
  // lightweight tree instances. Persisted as `decoration.treeSeed`/`Count`.
  treeSeed: number = DEFAULT_TREE_SEED;
  treePrototypeCount: number = DEFAULT_TREE_PROTOTYPE_COUNT;
  treePrototypes: TreePrototype[] = [];

  // Generated world data
  envelopes: Envelope[]; // Road shape from graph.segments (asphalt, wider than the road borders)
  roadBorders: Segment[]; // Polygon union of envelopes (road shape)
  separatorBorders: Segment[]; // Center lines of hard-separated two-way roads
  buildings: Building[];
  trees: Tree[];
  laneGuides: Segment[];

  // Whether buildings come from real OSM footprints (`'osm'`) or the procedural
  // generator (`'generated'`, default). OSM buildings are never overwritten by
  // building generation, so editing roads after an import keeps real footprints.
  buildingSource: BuildingSource = 'generated';

  markings: Marking[];
  trafficLights: TrafficLights;
  corridors: Corridor[] = [];

  // Viewport state
  zoom?: number;
  offset?: Point;

  // Road signage placement caches, keyed by `graphRevision`.
  #signageRenderer = new WorldSignageRenderer();
  #roadMarkingsRenderer = new WorldRoadMarkingsRenderer();
  #parkingLanes = new ParkingLaneCache();
  #bridgeRenderer = new WorldBridgeRenderer();
  #itemsRenderer = new WorldItemsRenderer();
  #drawOrderCache: {
    revision: number;
    count: number;
    envelopes: Envelope[];
    // The tier-sorted envelopes by place, so a frame asks for the visible
    // ones (in tier order) instead of testing every envelope's box.
    index: StaticIndex<Envelope>;
  } | null = null;
  // The static-geometry index: one `StaticIndex` per kind, built on first use
  // and rebuilt when that kind's source changed (see `#staticLayer`).
  #staticLayers: Partial<Record<StaticGeometryKind, StaticLayer>> = {};
  // The key every graph-derived cache uses (tier-sorted envelopes, signage
  // placements, the junctions of the lights). It changes only when someone
  // says the graph changed (`markGraphChanged()`), or the world editor's
  // detector sees it (`syncGraphRevision()`) — never by hashing per frame.
  #graphRevision = 0;
  // Last hash seen by `syncGraphRevision()`; null until its first call.
  #detectedGraphHash: string | null = null;

  constructor(
    graph: Graph,
    roadWidth: number = 100,
    roadRoundness: number = 10,
    buildingWidth: number = 150,
    buildingMinLength: number = 150,
    spacing: number = 50,
    treeSize: number = 160,
  ) {
    this.graph = graph;
    this.roadWidth = roadWidth;
    this.roadRoundness = roadRoundness;
    this.buildingWidth = buildingWidth;
    this.buildingMinLength = buildingMinLength;
    this.spacing = spacing;
    this.treeSize = treeSize;

    this.envelopes = [];
    this.roadBorders = [];
    this.separatorBorders = [];
    this.buildings = [];
    this.trees = [];
    this.laneGuides = [];

    this.markings = [];
    this.trafficLights = new TrafficLights(this.graph, this.markings);

    this.generate();
  }

  /**
   * Version of the road graph as the caches see it. Every cache derived from
   * the graph is keyed by this number, so a draw costs no `Graph.hash()`.
   */
  get graphRevision(): number {
    return this.#graphRevision;
  }

  /**
   * Tell the world its graph was changed in place (a point or segment added,
   * moved or removed, or segment metadata edited). Invalidates every
   * graph-derived cache on the next draw. A simulator never needs it — it
   * loads a world and only reads the graph.
   */
  markGraphChanged(): void {
    this.#graphRevision++;
  }

  /**
   * Change detector for a host whose tools edit the graph freely (the world
   * editor): hashes the graph — O(n) — and bumps `graphRevision` when the hash
   * differs from the previous call. Returns the hash. Call it once per frame,
   * before `draw()`; no other host should call it.
   */
  syncGraphRevision(): string {
    const hash = this.graph.hash();
    if (hash !== this.#detectedGraphHash) {
      this.#detectedGraphHash = hash;
      this.#graphRevision++;
    }
    return hash;
  }

  /** Build a world from its saved shape. Blocks until it is built. */
  static load(input: World | WorldFileInfo): World {
    return drainGenerator(World.loadGen(input));
  }

  /**
   * {@link load} as a generator that yields a `[0, 1]` progress fraction while
   * the road geometry — nearly all of the cost on a city-sized world — is
   * rebuilt, so a page can time-slice it with `runChunkedGenerator`. `load`
   * drains this same generator, so both give the same world.
   */
  static *loadGen(input: World | WorldFileInfo): Generator<number, World> {
    // A validated file (`parseWorldInfo`) and a live World share the fields
    // read below; the rest of this method treats both as the saved shape.
    const info = input as World;
    // Oldest saves carry no version at all.
    const infoVersion = (info as LegacyWorldInfo).version ?? 1;
    if (infoVersion > WORLD_SCHEMA_VERSION) {
      throw new Error(
        `World format ${infoVersion} is newer than this build reads (${WORLD_SCHEMA_VERSION}).`,
      );
    }

    // Create a world with default graph, properties will be overwritten
    const world = new World(new Graph());
    // Load graph structure first
    world.graph = Graph.load(info.graph);

    // Load world parameters
    // Load world parameters (a file that omits one keeps the default).
    world.roadWidth = info.roadWidth ?? world.roadWidth;
    world.roadRoundness = info.roadRoundness ?? world.roadRoundness;
    world.buildingWidth = info.buildingWidth ?? world.buildingWidth;
    world.buildingMinLength = info.buildingMinLength ?? world.buildingMinLength;
    world.spacing = info.spacing ?? world.spacing;
    world.treeSize = info.treeSize ?? world.treeSize;

    // Load authored, must-have data.
    // A marking of an unknown type loads as null: skip it, keep the rest.
    world.markings = (info.markings ?? [])
      .map((m) => loadMarking(m))
      .filter((m): m is Marking => m !== null);
    world.corridors = loadWorldCorridors(info);
    world.zoom = info.zoom ?? world.zoom;
    world.offset = info.offset ?? world.offset;
    // Building provenance (additive; absent → generated for legacy saves).
    world.buildingSource =
      (info as LegacyWorldInfo).buildingSource ?? 'generated';

    // Rebuild cheap road geometry from the graph (dropped from v2 files, and
    // recomputed rather than trusted even for v1 files — it is deterministic).
    yield* WorldGenerator.generateRoadsGen(world);

    const decoration = (info as LegacyWorldInfo).decoration;
    if (decoration) {
      // --- v2 lean format: compact decoration + reproducible prototypes ---
      world.treeSeed = decoration.treeSeed ?? DEFAULT_TREE_SEED;
      world.treePrototypeCount =
        decoration.treePrototypeCount ?? DEFAULT_TREE_PROTOTYPE_COUNT;
      world.treePrototypes = buildTreePrototypes(
        world.treeSeed,
        world.treePrototypeCount,
      );
      world.trees = (decoration.trees ?? []).map((inst) =>
        loadTreeInstance(inst, world),
      );
      world.buildings = (decoration.buildings ?? []).map((b) =>
        Building.loadFootprint(b),
      );
    } else {
      // --- v1 back-compat: file carries baked geometry. Convert into the lean
      // model so a re-save emits v2. Tree canopy shapes become prototype-based
      // (they differ slightly from the baked originals); positions are kept. ---
      world.treeSeed = DEFAULT_TREE_SEED;
      world.treePrototypeCount = DEFAULT_TREE_PROTOTYPE_COUNT;
      world.treePrototypes = buildTreePrototypes(
        world.treeSeed,
        world.treePrototypeCount,
      );
      const rand = mulberry32((world.treeSeed ^ 0x9e3779b9) >>> 0);
      const legacyTrees = (info.trees ?? []) as { center: Point }[];
      world.trees = legacyTrees.map((t) => {
        const p = Math.floor(rand() * world.treePrototypeCount);
        const type = rand() < 0.6 ? 0 : rand() < 0.5 ? 1 : 2;
        const scale = lerp(0.8, 1.2, rand());
        return new Tree(
          new Point(t.center.x, t.center.y),
          world.treeSize,
          world.treePrototypes[p],
          p,
          type,
          scale,
        );
      });
      world.buildings = (info.buildings ?? []).map((b) => Building.load(b));
    }

    // Upgrade an older save: run, in order, every step it has not had yet.
    for (const migration of WORLD_MIGRATIONS) {
      if (infoVersion < migration.toVersion) migration.apply(world);
    }

    WorldGenerator.reanchorMarkings(world);
    world.trafficLights = new TrafficLights(
      world.graph,
      world.markings,
      world.graphRevision,
    );

    return world;
  }

  /**
   * Serializes to the lean world schema: must-have data (graph, params,
   * markings, corridors, viewport) plus a compact `decoration` block (tree seed
   * + prototype count + lightweight tree instances, and footprint-only
   * buildings). Derived road geometry (envelopes, road borders, lane guides,
   * separator borders) is intentionally dropped and rebuilt on load.
   *
   * Every part is written by its own explicit serializer and holds plain data
   * only — no live object reaches `JSON.stringify`, so a field added to a
   * class does not change the file format by accident.
   */
  toJSON(): object {
    return {
      version: WORLD_SCHEMA_VERSION,
      graph: this.graph.toJSON(),
      roadWidth: this.roadWidth,
      roadRoundness: this.roadRoundness,
      buildingWidth: this.buildingWidth,
      buildingMinLength: this.buildingMinLength,
      spacing: this.spacing,
      treeSize: this.treeSize,
      markings: this.markings.map((m) => m.toJSON()),
      corridors: this.corridors.map((c) => c.toJSON()),
      zoom: this.zoom,
      offset: this.offset && toXY(this.offset),
      buildingSource: this.buildingSource,
      decoration: {
        treeSeed: this.treeSeed,
        treePrototypeCount: this.treePrototypeCount,
        trees: this.trees.map((t) => t.toInstance()),
        buildings: this.buildings.map((b) => b.toFootprint()),
      },
    };
  }

  generate(opts?: {
    roads?: boolean;
    buildings?: boolean;
    trees?: boolean;
  }): void {
    this.#drawOrderCache = null;
    WorldGenerator.generate(this, opts);
  }

  /**
   * Cooperative, time-sliced generation that keeps the UI responsive and
   * reports progress. Used for large OSM imports and "Regenerate items".
   */
  async generateAsync(opts?: {
    roads?: boolean;
    buildings?: boolean;
    trees?: boolean;
    onProgress?: GenerationProgressCallback;
  }): Promise<void> {
    this.#drawOrderCache = null;
    await WorldGenerator.generateAsync(this, opts);
    // Envelopes were repopulated in place (stable array ref, unchanged graph
    // hash); drop the cache so the next draw rebuilds the tier order from the
    // freshly generated set.
    this.#drawOrderCache = null;
  }

  #staticSource<K extends StaticGeometryKind>(
    kind: K,
  ): readonly StaticGeometry[K][] {
    const sources: {
      [P in StaticGeometryKind]: readonly StaticGeometry[P][];
    } = {
      roadBorders: this.roadBorders,
      envelopes: this.envelopes,
      segments: this.graph.segments,
      buildings: this.buildings,
      trees: this.trees,
    };
    return sources[kind];
  }

  /**
   * The index of one kind, built on first use. It is rebuilt when its source
   * is another array, has another length, or starts or ends with another
   * object — which is how generation changes roads, buildings and trees (it
   * refills or replaces the arrays with new objects). Graph segments are
   * edited in place, so their index also follows `graphRevision`.
   */
  #staticLayer<K extends StaticGeometryKind>(
    kind: K,
  ): StaticIndex<StaticGeometry[K]> {
    const source = this.#staticSource(kind);
    const count = source.length;
    const revision = kind === 'segments' ? this.#graphRevision : 0;
    const layer = this.#staticLayers[kind];
    if (
      layer &&
      layer.source === source &&
      layer.count === count &&
      layer.first === source[0] &&
      layer.last === source[count - 1] &&
      layer.revision === revision
    ) {
      return layer.index as StaticIndex<StaticGeometry[K]>;
    }
    const index = new StaticIndex<StaticGeometry[K]>(source, STATIC_BOX[kind]);
    this.#staticLayers[kind] = {
      source,
      count,
      first: source[0],
      last: source[count - 1],
      revision,
      index: index as StaticIndex<unknown>,
    };
    return index;
  }

  /**
   * The items of one kind whose box overlaps the rectangle grown by `margin`,
   * in their original order — the same answer as testing every item, without
   * the scan. Used by `draw()` with the frame's visible rectangle.
   */
  queryVisible<K extends StaticGeometryKind>(
    kind: K,
    rect: VisibleWorldRect,
    margin: number = 0,
  ): StaticGeometry[K][] {
    return this.#staticLayer(kind).queryRect(
      rect.minX - margin,
      rect.minY - margin,
      rect.maxX + margin,
      rect.maxY + margin,
    );
  }

  /**
   * The items of one kind whose box overlaps the square of half-width
   * `radius` around a point, in their original order: a superset of
   * everything within `radius`, for a caller with its own exact distance test
   * (the 3D camera, the item render radius).
   */
  queryNear<K extends StaticGeometryKind>(
    kind: K,
    x: number,
    y: number,
    radius: number,
  ): StaticGeometry[K][] {
    return this.#staticLayer(kind).queryNear(x, y, radius);
  }

  /** The painted lines of a segment's parking lanes, cut at the junctions. */
  parkingLinesOf(seg: Segment): readonly (readonly [Point, Point])[] {
    return this.#parkingLanes.linesOf(
      seg,
      this.graph.segments,
      this.#graphRevision,
    );
  }

  /** Back-compat accessor: the primary (first) corridor, or null. */
  get corridor(): Corridor | null {
    return this.corridors[0] ?? null;
  }

  /**
   * Builds a single dynamic corridor from `start` to `end` and makes it the
   * world's only corridor. Used by the race game and training simulator to
   * constrain cars to a computed path.
   */
  generateCorridor(start: Point, end: Point, extendEnd: boolean = false): void {
    WorldGenerator.generateCorridor(this, start, end, extendEnd);
  }

  /** Adds an authored corridor (e.g. from the corridor editor). */
  addCorridor(corridor: Corridor): void {
    this.corridors.push(corridor);
  }

  /**
   * All collision boundaries cars must respect: road borders, hard-separation
   * center lines, and every corridor's walls.
   */
  getCollisionBorders(): Segment[] {
    const borders: Segment[] = [...this.roadBorders, ...this.separatorBorders];
    for (const corridor of this.corridors) {
      borders.push(...corridor.borders);
    }
    return borders;
  }

  /**
   * Advances the world's simulation state by one step (today: the
   * traffic-light clock). Callers that step a world call this exactly once per
   * simulation step; `draw()` never advances time, so render throttling,
   * pausing or drawing twice cannot change how fast lights cycle.
   */
  update(): void {
    this.trafficLights.step();
  }

  draw(ctx: CanvasRenderingContext2D, options: WorldDrawOptions): void {
    const {
      viewPoint,
      cars = [],
      bestCar = null,
      showStartMarkings = true,
      renderRadius = 1000,
      carAlpha = 0.2,
      showCarNames = false,
      layers: layerOverrides,
      screenBounds,
    } = options;

    const layers: WorldLayerVisibility = {
      ...DEFAULT_LAYER_VISIBILITY,
      ...layerOverrides,
    };

    // Let the lights see an edited road or a new light. What they show changes
    // in `update()`, not here. No `Graph.hash()` is computed anywhere in a draw.
    this.trafficLights.sync(this.#graphRevision);

    if (layers.roads) {
      this.#drawRoadLayer(ctx, screenBounds);
    }

    // Draw road markings (yield, stop, start, crosswalks, lights)
    if (layers.markings) {
      this.#drawMarkingLayer(ctx, screenBounds, showStartMarkings);
    }

    // Draw corridors (consistent style, owned by Corridor.draw)
    if (layers.corridors) {
      for (const corridor of this.corridors) {
        corridor.draw(ctx);
      }
    }

    // Draw cars (draw-time input, always shown). Cars outside the frame's
    // rectangle are skipped; the highlighted car below never is, because its
    // sensor rays reach further than the cull margin.
    for (const car of cars) {
      if (screenBounds && !pointInView(car, screenBounds)) continue;
      drawCar(ctx, car.toDrawData(), {
        alpha: carAlpha,
        showName: showCarNames,
      });
    }
    if (bestCar) {
      drawCar(ctx, bestCar.toDrawData(), {
        showSensor: true,
        showName: showCarNames,
      });
    }

    // Decorative items: flat placeholders and distance-sorted pseudo-3D.
    // Only what can be within the render radius is handed over (the renderer
    // keeps its exact distance test), and the flat placeholders are limited
    // to the frame's rectangle.
    const near = <K extends 'buildings' | 'trees'>(
      kind: K,
    ): StaticGeometry[K][] =>
      this.queryNear(kind, viewPoint.x, viewPoint.y, renderRadius);
    const inFrame = <K extends 'buildings' | 'trees'>(
      kind: K,
    ): readonly StaticGeometry[K][] =>
      screenBounds
        ? this.queryVisible(kind, screenBounds)
        : this.#staticSource(kind);
    this.#itemsRenderer.draw(ctx, {
      buildings: layers.buildings ? near('buildings') : [],
      trees: layers.trees ? near('trees') : [],
      baseBuildings: layers.itemBases ? inFrame('buildings') : [],
      baseTrees: layers.itemBases ? inFrame('trees') : [],
      viewPoint,
      renderRadius,
      showItemBases: layers.itemBases,
      showBuildings: layers.buildings,
      showTrees: layers.trees,
      flatRoofs: this.buildingSource === 'osm',
      zoom: this.zoom,
    });
  }

  /** Roads layer: tier-sorted asphalt, bridges, borders, lane/parking marks,
   *  one-way arrows, and all road signage. */
  #drawRoadLayer(
    ctx: CanvasRenderingContext2D,
    screenBounds: WorldDrawOptions['screenBounds'],
  ): void {
    const revision = this.#graphRevision;
    // Draw road envelopes (asphalt style, more wider then road borders itself)
    // Tier-sorted: higher-class roads paint on top of lower-class at overlaps.
    // Only the envelopes whose box overlaps the frame's rectangle, still in
    // tier order.
    const allOrdered = this.#getDrawOrderedEnvelopes();
    const ordered: readonly Envelope[] = screenBounds
      ? this.#drawOrderCache!.index.queryRect(
          screenBounds.minX,
          screenBounds.minY,
          screenBounds.maxX,
          screenBounds.maxY,
        )
      : allOrdered;
    for (let i = 0; i < ordered.length; i++) {
      const env = ordered[i];
      const seg = env.skeleton;
      const fill = getRoadFillColor(seg.highwayType);
      drawEnvelope(ctx, env, { fill, stroke: fill, lineWidth: 15 });
    }

    // Draw bridge elevation shadows (under borders, above asphalt fills).
    this.#bridgeRenderer.drawShadows(ctx, ordered, screenBounds);

    // Draw road borders (solid white lines)
    const borders: readonly Segment[] = screenBounds
      ? this.queryVisible('roadBorders', screenBounds, WORLD_CULL_MARGIN_PX)
      : this.roadBorders;
    for (const seg of borders) {
      drawSegment(ctx, seg, { color: 'white', width: 4 });
    }

    // The graph segments near the frame, in graph order; the two renderers
    // below keep their own exact test.
    const segments: readonly Segment[] = screenBounds
      ? this.queryVisible('segments', screenBounds, WORLD_CULL_MARGIN_PX)
      : this.graph.segments;

    // Draw lane separators or direction arrows
    this.#roadMarkingsRenderer.drawLaneMarkings(ctx, segments, screenBounds);

    // Draw parking lanes divided into bays (from segment metadata)
    this.#roadMarkingsRenderer.drawParkingLanes(
      ctx,
      segments,
      (seg) => this.parkingLinesOf(seg),
      screenBounds,
    );

    // Draw one-way arrows
    this.#signageRenderer.drawOneWayArrows(
      ctx,
      this.graph,
      revision,
      screenBounds,
    );

    // Draw bridge deck details: concrete overlay, parapet railings,
    // guardrail posts, and expansion joints.
    this.#bridgeRenderer.drawDetails(ctx, ordered, screenBounds);

    // Draw road name labels
    this.#signageRenderer.drawRoadNames(
      ctx,
      this.graph,
      revision,
      this.zoom,
      screenBounds,
    );

    // Draw speed limit signs
    this.#signageRenderer.drawSpeedLimits(
      ctx,
      this.graph,
      revision,
      this.zoom,
      screenBounds,
    );

    // Draw road shield badges (ref) and gantry exit signs (destination)
    this.#signageRenderer.drawRoadShields(
      ctx,
      this.graph,
      revision,
      this.zoom,
      screenBounds,
    );
    this.#signageRenderer.drawExitSigns(
      ctx,
      this.graph,
      revision,
      this.zoom,
      screenBounds,
    );
  }

  /** Markings layer: yield/stop/start/crossing/light markings, viewport-culled. */
  #drawMarkingLayer(
    ctx: CanvasRenderingContext2D,
    screenBounds: WorldDrawOptions['screenBounds'],
    showStartMarkings: boolean,
  ): void {
    for (const marking of this.markings) {
      if (screenBounds && !pointInView(marking.center, screenBounds)) {
        continue;
      }
      if (!(marking instanceof Start) || showStartMarkings) {
        marking.draw(ctx);
      }
    }
  }

  /**
   * Tier-sorted envelopes, recomputed only when the graph revision changes.
   * Higher-class roads paint on top at overlaps.
   */
  #getDrawOrderedEnvelopes(): Envelope[] {
    // Key on the envelope count as well as the revision: async generation
    // repopulates `this.envelopes` WITHOUT a graph change, so a revision-only
    // key would keep serving the pre-generation (empty/old) set and leave the
    // roads unfilled until the next graph change.
    const revision = this.#graphRevision;
    if (
      !this.#drawOrderCache ||
      this.#drawOrderCache.revision !== revision ||
      this.#drawOrderCache.count !== this.envelopes.length
    ) {
      const envelopes = sortEnvelopesByTier(this.envelopes);
      this.#drawOrderCache = {
        revision,
        count: this.envelopes.length,
        envelopes,
        index: new StaticIndex(envelopes, (env, out) => {
          const b = polygonBounds(env.polygon);
          out.minX = b.minX;
          out.minY = b.minY;
          out.maxX = b.maxX;
          out.maxY = b.maxY;
        }),
      };
    }
    return this.#drawOrderCache.envelopes;
  }
}
