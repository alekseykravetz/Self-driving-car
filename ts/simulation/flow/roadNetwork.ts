import type { Graph } from '../../math/graph/graph.js';
import type { Point } from '../../math/primitives/point.js';
import type { Segment } from '../../math/primitives/segment.js';
import type { XY } from '../../math/serialization.js';
import { LANE_WIDTH_PX, worldPixelsToMeters } from '../../math/worldUnits.js';

/**
 * The road network of the traffic flow: the drawn `Graph` compiled into
 * directed links between junctions. A road that is only bent, not crossed, is
 * one link however many segments draw it, so a city of 20,000 segments moves
 * and is measured on a few thousand links.
 *
 * It is a snapshot: compile it again after the graph changes.
 */
export interface RoadNetwork {
  /** Indexed by `RoadNode.id`. */
  nodes: readonly RoadNode[];
  /** Indexed by `RoadLink.id`. */
  links: readonly RoadLink[];
}

/** A junction, a dead end, or a place where the road itself changes. */
export interface RoadNode {
  id: number;
  point: Point;
  /** Drawn roads that meet here, whatever their direction; 1 = a dead end. */
  roads: number;
  /** Ids of the links that end here. */
  incoming: readonly number[];
  /** Ids of the links that start here. */
  outgoing: readonly number[];
}

/** One travel direction of a road between two nodes. */
export interface RoadLink {
  id: number;
  /** Node ids, in travel direction. */
  from: number;
  to: number;
  /** Centreline of the whole road (not of a lane), in travel direction. */
  points: readonly Point[];
  /**
   * The drawn segments under the link, in travel order: `segments[i]` runs
   * between `points[i]` and `points[i + 1]`, possibly drawn the other way.
   */
  segments: readonly Segment[];
  /** World pixels. */
  length: number;
  /** Lanes in this direction. */
  lanes: number;
  /** Lanes of the whole road, both directions together. */
  roadLanes: number;
  speedKmh: number;
  /** Seconds to drive the whole link on an empty road. */
  travelSeconds: number;
  roadType: string | undefined;
  roundabout: boolean;
  /** Id of the other direction of the same road; -1 on a one-way road. */
  opposite: number;
  /** Ids of the links a car may take at the end of this one. */
  nextLinks: readonly number[];
  /** Ids of the links a car may arrive from: `nextLinks` reversed. */
  previousLinks: readonly number[];
}

/** Ways an OSM import keeps as "roads" that no car drives on. */
const NOT_DRIVABLE = new Set([
  'bridleway',
  'bus_guideway',
  'construction',
  'corridor',
  'cycleway',
  'elevator',
  'footway',
  'path',
  'pedestrian',
  'platform',
  'proposed',
  'raceway',
  'steps',
]);

/** Speed of a road that carries no limit of its own, by road type (km/h). */
const DEFAULT_SPEED_KMH: Readonly<Record<string, number>> = {
  motorway: 110,
  motorway_link: 60,
  trunk: 90,
  trunk_link: 60,
  primary: 70,
  primary_link: 50,
  secondary: 50,
  secondary_link: 40,
  tertiary: 50,
  tertiary_link: 40,
  unclassified: 50,
  residential: 40,
  living_street: 20,
  service: 20,
  track: 20,
};
const UNKNOWN_ROAD_SPEED_KMH = 50;
/** A ring is this slow because of its curve, whatever the sign says. */
const ROUNDABOUT_SPEED_KMH = 30;
/** Two directions squeezing past each other on a single lane. */
const SHARED_LANE_SPEED_KMH = 20;

/** A change of direction sharper than this is a U-turn, not a turn. */
const U_TURN_COSINE = Math.cos((150 * Math.PI) / 180);

/** What every segment of one link has in common. */
interface RoadProfile {
  oneWay: boolean;
  roadLanes: number;
  speedKmh: number;
  roadType: string | undefined;
  roundabout: boolean;
}

/** A drawn segment with its ends as vertex indices. */
interface Edge extends RoadProfile {
  segment: Segment;
  start: number;
  end: number;
}

/** The parts of a link that are still being filled in. */
interface LinkDraft extends RoadLink {
  nextLinks: number[];
  previousLinks: number[];
}

interface NodeDraft extends RoadNode {
  incoming: number[];
  outgoing: number[];
}

export function compileRoadNetwork(graph: Graph): RoadNetwork {
  const vertices: Point[] = [];
  /** Per vertex: indices of the edges that touch it. */
  const edgesAt: number[][] = [];
  const edges = collectEdges(graph.segments, vertices, edgesAt);

  const nodes: NodeDraft[] = [];
  const nodeIds = new Int32Array(vertices.length).fill(-1);
  const addNode = (vertex: number): void => {
    nodeIds[vertex] = nodes.length;
    nodes.push({
      id: nodes.length,
      point: vertices[vertex],
      roads: edgesAt[vertex].length,
      incoming: [],
      outgoing: [],
    });
  };
  edgesAt.forEach((touching, vertex) => {
    if (!isRoadContinuedAt(vertex, touching, edges)) addNode(vertex);
  });

  const links: LinkDraft[] = [];
  const isTraced = new Uint8Array(edges.length);
  const traceFrom = (edgeIndex: number, startVertex: number): void => {
    addLinks(
      traceRoad(edgeIndex, startVertex, edges, edgesAt, nodeIds, isTraced),
      edges,
      vertices,
      nodeIds,
      nodes,
      links,
    );
  };
  edges.forEach((edge, index) => {
    if (isTraced[index]) return;
    if (nodeIds[edge.start] >= 0) traceFrom(index, edge.start);
    else if (nodeIds[edge.end] >= 0) traceFrom(index, edge.end);
  });
  // What is left are closed rings that no other road touches.
  edges.forEach((edge, index) => {
    if (isTraced[index]) return;
    addNode(edge.start);
    traceFrom(index, edge.start);
  });

  for (const node of nodes) connectTurns(node, links);
  return { nodes, links };
}

/**
 * Distance of a lane's centre from the road's centreline, in world pixels,
 * towards the right of travel (see `rightOf`); negative = to the left. Lane 0
 * is the leftmost lane of the link's own direction.
 */
export function laneOffset(
  link: Pick<RoadLink, 'lanes' | 'roadLanes'>,
  lane: number,
): number {
  // Traffic keeps right, so a direction owns the rightmost lanes of the road.
  return (link.roadLanes / 2 - link.lanes + lane + 0.5) * LANE_WIDTH_PX;
}

/** The unit vector to the right of a unit travel direction (y points down). */
export function rightOf(direction: XY): XY {
  return { x: -direction.y, y: direction.x };
}

/** Unit vector of the last piece of a link, or of the first one. */
export function directionAt({ points }: RoadLink, end: 'start' | 'end'): XY {
  const i = end === 'start' ? 1 : points.length - 1;
  const dx = points[i].x - points[i - 1].x;
  const dy = points[i].y - points[i - 1].y;
  const length = Math.hypot(dx, dy) || 1;
  return { x: dx / length, y: dy / length };
}

/** How far a car turns between two links (rad), positive = to the right. */
export function turnAngle(from: RoadLink, to: RoadLink): number {
  const a = directionAt(from, 'end');
  const b = directionAt(to, 'start');
  return Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y);
}

/** Indexes the drivable segments by the vertices they share. */
function collectEdges(
  segments: readonly Segment[],
  vertices: Point[],
  edgesAt: number[][],
): Edge[] {
  // `Point.equals` is an exact x/y compare, so the "x,y" key is equivalent.
  const vertexByKey = new Map<string, number>();
  const vertexOf = (point: Point): number => {
    const key = `${point.x},${point.y}`;
    let vertex = vertexByKey.get(key);
    if (vertex === undefined) {
      vertex = vertices.length;
      vertexByKey.set(key, vertex);
      vertices.push(point);
      edgesAt.push([]);
    }
    return vertex;
  };

  const edges: Edge[] = [];
  for (const segment of segments) {
    if (NOT_DRIVABLE.has(segment.highwayType ?? '')) continue;
    const start = vertexOf(segment.p1);
    const end = vertexOf(segment.p2);
    if (start === end) continue;
    edgesAt[start].push(edges.length);
    edgesAt[end].push(edges.length);
    edges.push({ segment, start, end, ...profileOf(segment) });
  }
  return edges;
}

function profileOf(segment: Segment): RoadProfile {
  const { oneWay, highwayType: roadType } = segment;
  const roundabout = segment.roundabout === true;
  // The same defaults as the painted lanes (`laneGuidesForSegment`).
  const roadLanes = Math.max(
    1,
    Math.round(segment.lanes ?? (oneWay ? 1 : 2)) || 1,
  );
  const limit =
    segment.maxSpeed !== undefined && segment.maxSpeed > 0
      ? segment.maxSpeed
      : (DEFAULT_SPEED_KMH[roadType ?? ''] ?? UNKNOWN_ROAD_SPEED_KMH);
  const speedKmh = Math.min(
    limit,
    roundabout ? ROUNDABOUT_SPEED_KMH : Infinity,
    !oneWay && roadLanes === 1 ? SHARED_LANE_SPEED_KMH : Infinity,
  );
  return { oneWay, roadLanes, speedKmh, roadType, roundabout };
}

/** Whether a vertex is only a bend: one road goes through, unchanged. */
function isRoadContinuedAt(
  vertex: number,
  touching: readonly number[],
  edges: readonly Edge[],
): boolean {
  if (touching.length !== 2) return false;
  const a = edges[touching[0]];
  const b = edges[touching[1]];
  if (
    a.oneWay !== b.oneWay ||
    a.roadLanes !== b.roadLanes ||
    a.speedKmh !== b.speedKmh ||
    a.roadType !== b.roadType ||
    a.roundabout !== b.roundabout
  ) {
    return false;
  }
  // The drawn direction matters on a one-way road, and where it decides which
  // side gets the odd lane (see `addLinks`).
  const isDirectionFree =
    !a.oneWay && (a.roadLanes === 1 || !(a.roadLanes % 2));
  return isDirectionFree || (a.end === vertex) !== (b.end === vertex);
}

/** A road followed from node to node: `vertices` has one more than `edges`. */
interface TracedRoad {
  edges: number[];
  vertices: number[];
}

function traceRoad(
  firstEdge: number,
  startVertex: number,
  edges: readonly Edge[],
  edgesAt: readonly (readonly number[])[],
  nodeIds: Int32Array,
  isTraced: Uint8Array,
): TracedRoad {
  const road: TracedRoad = { edges: [], vertices: [startVertex] };
  let edgeIndex = firstEdge;
  let vertex = startVertex;
  for (;;) {
    const edge = edges[edgeIndex];
    isTraced[edgeIndex] = 1;
    vertex = edge.start === vertex ? edge.end : edge.start;
    road.edges.push(edgeIndex);
    road.vertices.push(vertex);
    if (nodeIds[vertex] >= 0) break;
    const [a, b] = edgesAt[vertex];
    edgeIndex = a === edgeIndex ? b : a;
  }
  // Follow the drawn direction, so that link order is the traffic direction.
  if (edges[firstEdge].start !== startVertex) {
    road.edges.reverse();
    road.vertices.reverse();
  }
  return road;
}

/** Adds the one or two directed links of a traced road. */
function addLinks(
  road: TracedRoad,
  edges: readonly Edge[],
  vertices: readonly Point[],
  nodeIds: Int32Array,
  nodes: readonly NodeDraft[],
  links: LinkDraft[],
): void {
  const { oneWay, roadLanes, speedKmh, roadType, roundabout } =
    edges[road.edges[0]];
  const points = road.vertices.map((vertex) => vertices[vertex]);
  const segments = road.edges.map((index) => edges[index].segment);
  const length = segments.reduce((sum, segment) => sum + segment.length(), 0);
  const travelSeconds = worldPixelsToMeters(length) / (speedKmh / 3.6);
  const from = nodeIds[road.vertices[0]];
  const to = nodeIds[road.vertices[road.vertices.length - 1]];

  const add = (
    direction: Pick<
      RoadLink,
      'from' | 'to' | 'points' | 'segments' | 'lanes' | 'opposite'
    >,
  ): void => {
    const id = links.length;
    links.push({
      id,
      ...direction,
      length,
      roadLanes,
      speedKmh,
      travelSeconds,
      roadType,
      roundabout,
      nextLinks: [],
      previousLinks: [],
    });
    nodes[direction.from].outgoing.push(id);
    nodes[direction.to].incoming.push(id);
  };

  if (oneWay) {
    add({ from, to, points, segments, lanes: roadLanes, opposite: -1 });
    return;
  }
  // The file has only the total. An odd lane goes to the drawn direction; a
  // single lane serves both.
  const forward = links.length;
  add({
    from,
    to,
    points,
    segments,
    lanes: Math.ceil(roadLanes / 2),
    opposite: forward + 1,
  });
  add({
    from: to,
    to: from,
    points: [...points].reverse(),
    segments: [...segments].reverse(),
    lanes: Math.max(1, Math.floor(roadLanes / 2)),
    opposite: forward,
  });
}

/**
 * Decides which links a car may take at a node. Turning back is the last
 * resort: into the other carriageway of a divided road only when no ordinary
 * turn exists, and into the same road only at a dead end.
 */
function connectTurns(node: RoadNode, links: readonly LinkDraft[]): void {
  for (const incomingId of node.incoming) {
    const incoming = links[incomingId];
    const others = node.outgoing.filter((id) => id !== incoming.opposite);
    const turns = others.filter((id) => !isUTurn(incoming, links[id]));
    incoming.nextLinks =
      turns.length > 0
        ? turns
        : others.length > 0
          ? others
          : [...node.outgoing];
    for (const id of incoming.nextLinks)
      links[id].previousLinks.push(incomingId);
  }
}

function isUTurn(incoming: RoadLink, outgoing: RoadLink): boolean {
  const last = incoming.points.length - 1;
  const inX = incoming.points[last].x - incoming.points[last - 1].x;
  const inY = incoming.points[last].y - incoming.points[last - 1].y;
  const outX = outgoing.points[1].x - outgoing.points[0].x;
  const outY = outgoing.points[1].y - outgoing.points[0].y;
  const cosine =
    (inX * outX + inY * outY) / (Math.hypot(inX, inY) * Math.hypot(outX, outY));
  return cosine < U_TURN_COSINE;
}
