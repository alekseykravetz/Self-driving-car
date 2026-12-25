import type { Point } from '../math/primitives/point.js';
import type { Segment } from '../math/primitives/segment.js';
import type { Envelope } from '../math/primitives/envelope.js';
import type { Graph } from '../math/graph/graph.js';
import type { Car } from '../car/car.js';
import type { Marking } from './markings/marking.js';
import type { Corridor } from './corridor.js';
import type { Building } from './items/building.js';
import type { Tree, TreeInstance } from './items/tree.js';
import type { VisibleWorldRect } from '../math/primitives/rect.js';

export interface CarDrawOptions {
  showSensor?: boolean;
  showMask?: boolean;
  colorOverride?: string;
  alpha?: number;
  showName?: boolean;
}

export interface BuildingDrawOptions {
  viewPoint: Point;
  /** Draw a flat roof (just the ceiling) instead of the decorative pitched
   * red roof. Used for imported OSM footprints, whose arbitrary shapes don't
   * suit the rectangular pitched-roof geometry. */
  flatRoof?: boolean;
  /** Current viewport zoom (world units per canvas pixel). Used to gate the
   * roof house-number label so it only shows when zoomed in close enough. */
  zoom?: number;
}

/** Compact serialized building: footprint points + height (no `segments`).
 * `n` is the OSM house number (`addr:housenumber`), when present. */
export interface BuildingFootprint {
  poly: number[][];
  h: number;
  n?: string;
}

/** Where a world's buildings come from. `'generated'` (default) means the
 * procedural road-frontage generator owns them; `'osm'` means they are real
 * imported OSM footprints that generation must never overwrite. */
export type BuildingSource = 'osm' | 'generated';

/** The compact decoration block stored in a v2 world file. */
export interface WorldDecoration {
  treeSeed: number;
  treePrototypeCount: number;
  trees: TreeInstance[];
  buildings: BuildingFootprint[];
}

export interface TreeDrawOptions {
  viewPoint: Point;
}

/**
 * The static geometry of a world that can be asked for by place instead of
 * scanned: what does not move between two changes of the world.
 */
export interface StaticGeometry {
  /** `world.roadBorders`. */
  roadBorders: Segment;
  /** `world.envelopes`, in generation order. */
  envelopes: Envelope;
  /** `world.graph.segments`. */
  segments: Segment;
  buildings: Building;
  trees: Tree;
}
export type StaticGeometryKind = keyof StaticGeometry;

export interface IWorld {
  graph: Graph;
  markings: Marking[];
  roadBorders: Segment[];
  separatorBorders: Segment[];
  /** Asphalt road-surface polygons (per graph segment). */
  envelopes: Envelope[];
  /** Per-lane centerline segments. */
  laneGuides: Segment[];
  corridors: Corridor[];
  buildings: Building[];
  trees: Tree[];
  /** Provenance of `buildings`; OSM footprints render with flat roofs. */
  buildingSource?: BuildingSource;
  zoom?: number;
  offset?: Point;
  generateCorridor(start: Point, end: Point): void;
  /**
   * Advances the world's own simulation state (e.g. traffic lights) by one
   * step. Called exactly once per simulation step, never from `draw()`.
   */
  update(): void;
  draw(ctx: CanvasRenderingContext2D, options: WorldDrawOptions): void;
  /**
   * The items of one kind that could be within `radius` of a point, in their
   * original order: a superset (boxes overlapping the square around the
   * point), for a caller that then applies its own exact test. Optional — a
   * world without an index (the simple road) is scanned whole, which is the
   * same answer.
   */
  queryNear?<K extends StaticGeometryKind>(
    kind: K,
    x: number,
    y: number,
    radius: number,
  ): readonly StaticGeometry[K][];
  /**
   * The painted lines of a segment's parking lanes, cut where another road
   * meets it. Optional — the simple road has no parking and no junctions.
   */
  parkingLinesOf?(seg: Segment): readonly (readonly [Point, Point])[];
}

/**
 * The ordered set of world layers. Each layer has two orthogonal concerns:
 * visibility (drawn or not, cheap, per-frame) and generation (computed &
 * cached, expensive, on demand). The panel toggles visibility; the generator
 * owns generation.
 */
export type WorldLayerId =
  | 'roads' // envelopes + road borders + lane/dash/arrow markings + separators
  | 'markings' // stop/yield/light/crossing/parking/start/target markings
  | 'corridors' // authored corridors
  | 'itemBases' // building footprints + tree base circles (placeholders)
  | 'trees' // fully rendered pseudo-3D trees
  | 'buildings'; // fully rendered pseudo-3D buildings

export type WorldLayerVisibility = Record<WorldLayerId, boolean>;

export const DEFAULT_LAYER_VISIBILITY: WorldLayerVisibility = {
  roads: true,
  markings: true,
  corridors: true,
  itemBases: false,
  trees: true,
  buildings: true,
};

export type EditorType =
  | 'graph'
  | 'marking'
  | 'stop'
  | 'crossing'
  | 'start'
  | 'parking'
  | 'light'
  | 'target'
  | 'corridor'
  | 'yield'
  | 'inspect';

export interface WorldDrawOptions {
  viewPoint: Point;
  /** Cars to render on top of the world (draw-time input, not world state). */
  cars?: Car[];
  /** Highlighted car drawn with its sensor rays. */
  bestCar?: Car | null;
  showStartMarkings?: boolean;
  renderRadius?: number;
  carAlpha?: number;
  showCarNames?: boolean;
  /** Per-layer visibility mask, merged over DEFAULT_LAYER_VISIBILITY. */
  layers?: Partial<WorldLayerVisibility>;
  /**
   * Visible world rectangle for viewport culling — the ONE rectangle a host
   * computes per frame (`viewport.getVisibleBounds()`). When provided, roads,
   * envelopes, lane markings, parking lanes, bridges, markings, item
   * placeholders and cars that lie fully off-screen are skipped. Omit to draw
   * everything.
   */
  screenBounds?: VisibleWorldRect;
}

/**
 * Road metadata the graph editor stamps onto newly drawn segments. Owned by
 * the world domain; the `<world-editor-panel>` organism edits it.
 */
export interface BrushState {
  highwayType: string | undefined;
  lanes: number;
  oneWay: boolean;
  separated: boolean;
  name: string;
  nameEn: string;
  nameHe: string;
  nameAr: string;
  nameRu: string;
  maxSpeed: number | undefined;
  ref: string;
  bridge: boolean;
  laneMarkings: boolean;
  parkingLeft: boolean;
  parkingRight: boolean;
}

/**
 * Editable OSM-style metadata of an existing segment, as shown and edited by
 * the inspect tool.
 */
export interface SegmentMetadata {
  highwayType: string | undefined;
  lanes: number | undefined;
  oneWay: boolean;
  separated: boolean;
  name: string | undefined;
  nameEn?: string | undefined;
  nameHe?: string | undefined;
  nameAr?: string | undefined;
  nameRu?: string | undefined;
  maxSpeed: number | undefined;
  ref: string | undefined;
  bridge: boolean | undefined;
  laneMarkings: boolean | undefined;
  parkingLeft?: boolean | undefined;
  parkingRight?: boolean | undefined;
}

/**
 * The slice of the viewport the world-editor tools need. The real `Viewport`
 * satisfies it structurally, so the domain editors never import the viewport
 * layer.
 */
export interface EditorViewport {
  readonly canvas: HTMLCanvasElement;
  zoom: number;
  offset: Point;
  getMouse(e: PointerEvent | MouseEvent, subtractDragOffset?: boolean): Point;
}

/**
 * Storage the world-editor page needs, injected so the page coordinator does
 * not reach into the store or `localStorage` directly. Worlds cross this
 * boundary as plain serialized objects.
 */
export interface WorldEditorPersistence {
  /** The world last saved by the editor, or null. */
  getEditorWorld(): object | null;
  /** The store's currently active world, or null. */
  getActiveWorld(): object | null;
  /** Marks the editor's own world as the active store selection. */
  selectEditorWorld(): void;
  /** Persists the editor world; false when it could not be stored. */
  setEditorWorld(world: object): boolean;
  loadLayerVisibility(): Partial<WorldLayerVisibility> | null;
  saveLayerVisibility(visibility: WorldLayerVisibility): void;
}
