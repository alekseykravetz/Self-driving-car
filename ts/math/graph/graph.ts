import { MinHeap } from '../minHeap.js';
import { Point } from '../primitives/point.js';
import type {
  SegmentInfo,
  SegmentMetadataKey,
  SegmentMetadataKind,
} from '../primitives/segment.js';
import {
  Segment,
  SEGMENT_METADATA_KEYS,
  SEGMENT_METADATA_KINDS,
} from '../primitives/segment.js';
import type { XY } from '../serialization.js';
import { toXY } from '../serialization.js';
import { getNearestSegment } from '../utils.js';

/** A saved graph: exactly what `Graph.toJSON()` writes. */
export interface GraphInfo {
  points: XY[];
  segments: SegmentInfo[];
}

type MetadataKeyOfKind<Kind extends SegmentMetadataKind> = {
  [K in SegmentMetadataKey]: (typeof SEGMENT_METADATA_KINDS)[K] extends Kind
    ? K
    : never;
}[SegmentMetadataKey];

function metadataKeysOfKind<Kind extends SegmentMetadataKind>(
  kind: Kind,
): MetadataKeyOfKind<Kind>[] {
  return SEGMENT_METADATA_KEYS.filter(
    (key) => SEGMENT_METADATA_KINDS[key] === kind,
  ) as MetadataKeyOfKind<Kind>[];
}

// `Graph.hash()` folds every metadata field, by kind. Split once here so the
// per-segment loop does no classification.
const STRING_METADATA_KEYS = metadataKeysOfKind('string');
const NUMBER_METADATA_KEYS = metadataKeysOfKind('number');
const BOOLEAN_METADATA_KEYS = metadataKeysOfKind('boolean');
/** Hash term of an unset numeric field; no real `value * 10` reaches it. */
const HASH_NUMBER_UNSET = 0x7fffffff;
/** Hash term of an unset string field; a set one mixes its length (>= 0). */
const HASH_STRING_UNSET = -1;
// 32-bit FNV-1a parameters.
const FNV_OFFSET_BASIS = 2166136261 | 0;
const FNV_PRIME = 16777619;

/** A directed edge of the per-call routing index built by `getShortestPath`. */
interface RouteEdge {
  to: number;
  length: number;
}

/** A queued Dijkstra candidate: `node` reached at total `distance`. */
interface RouteCandidate {
  node: number;
  distance: number;
}

export class Graph {
  points: Point[];
  segments: Segment[];

  constructor(points: Point[] = [], segments: Segment[] = []) {
    this.points = points;
    this.segments = segments;
  }

  static load(info: Graph | GraphInfo): Graph {
    const savedPoints: readonly XY[] = info.points;
    const savedSegments: readonly (Segment | SegmentInfo)[] = info.segments;
    const points = savedPoints.map((i) => new Point(i.x, i.y));
    // Resolve segment endpoints through an exact-coordinate index instead of a
    // linear `points.find(p => p.equals(...))` per endpoint, which was
    // O(segments × points) and froze large worlds for seconds on load.
    // `Point.equals` is an exact x/y compare, so the "x,y" key is equivalent;
    // the first point wins on duplicate coordinates, as `find` did.
    const pointByCoord = new Map<string, Point>();
    for (const p of points) {
      const key = `${p.x},${p.y}`;
      if (!pointByCoord.has(key)) pointByCoord.set(key, p);
    }
    const pointAt = (p: XY): Point => pointByCoord.get(`${p.x},${p.y}`)!;
    // The saved segment is also its own metadata object: the constructor
    // copies every `SEGMENT_METADATA_KEYS` field from it and nothing else.
    const segments = savedSegments.map(
      (i) =>
        new Segment(pointAt(i.p1), pointAt(i.p2), i.oneWay, i.separated, i),
    );
    return new Graph(points, segments);
  }

  /**
   * The saved form: point positions and `Segment.toJSON()` per segment —
   * exactly what `load()` reads back, nothing derived.
   */
  toJSON(): GraphInfo {
    return {
      points: this.points.map(toXY),
      segments: this.segments.map((s) => s.toJSON()),
    };
  }

  /**
   * Cheap change-detection signature. Folds point coordinates, segment
   * endpoints/flags and EVERY metadata field (`SEGMENT_METADATA_KINDS`) into a
   * 32-bit hash (FNV-1a style), so a metadata edit also invalidates derived
   * caches (road signage placement, tier draw order, …) — a field added to
   * the list is hashed without touching this method. Runs every frame in the
   * editor, so it deliberately avoids `JSON.stringify` — on large worlds that
   * allocated a multi-megabyte string per frame and dominated the frame
   * budget.
   *
   * The value is an in-session cache key only; it is never saved.
   */
  hash(): string {
    // `h = Math.imul(h ^ n, FNV_PRIME)` mixes one term (`^` truncates `n` to
    // int32). Written out at each site rather than through a `mix()` closure
    // over `h`: on a 20k-segment world the closure form measured ~7 ms per
    // call against ~4.5 ms for this one.
    let h = FNV_OFFSET_BASIS;
    h = Math.imul(h ^ this.points.length, FNV_PRIME);
    for (const p of this.points) {
      h = Math.imul(h ^ (p.x * 1000), FNV_PRIME);
      h = Math.imul(h ^ (p.y * 1000), FNV_PRIME);
    }
    h = Math.imul(h ^ this.segments.length, FNV_PRIME);
    for (const s of this.segments) {
      h = Math.imul(h ^ (s.p1.x * 1000), FNV_PRIME);
      h = Math.imul(h ^ (s.p1.y * 1000), FNV_PRIME);
      h = Math.imul(h ^ (s.p2.x * 1000), FNV_PRIME);
      h = Math.imul(h ^ (s.p2.y * 1000), FNV_PRIME);
      // Booleans only: `oneWay`, `separated`, then two bits per boolean
      // metadata field (unset / false / true). Numeric fields are mixed as
      // their own terms below — packed into this word, a negative `layer`
      // (tunnels) sign-extended over every flag above it.
      let flags = (s.oneWay ? 1 : 0) | (s.separated ? 2 : 0);
      let shift = 2;
      for (let k = 0; k < BOOLEAN_METADATA_KEYS.length; k++) {
        if (shift > 30) {
          // The word is full: start another one.
          h = Math.imul(h ^ flags, FNV_PRIME);
          flags = 0;
          shift = 0;
        }
        const value = s[BOOLEAN_METADATA_KEYS[k]];
        if (value !== undefined) flags |= (value ? 2 : 1) << shift;
        shift += 2;
      }
      h = Math.imul(h ^ flags, FNV_PRIME);
      // Numbers: one term each, scaled to keep one decimal.
      for (let k = 0; k < NUMBER_METADATA_KEYS.length; k++) {
        const value = s[NUMBER_METADATA_KEYS[k]];
        h = Math.imul(
          h ^ (value === undefined ? HASH_NUMBER_UNSET : value * 10),
          FNV_PRIME,
        );
      }
      // Strings: folded per char behind their length, which both delimits
      // neighbouring fields and tells an unset field from an empty one.
      for (let k = 0; k < STRING_METADATA_KEYS.length; k++) {
        const value = s[STRING_METADATA_KEYS[k]];
        // A hand-edited file can hold a non-string here; hash it as unset.
        if (typeof value !== 'string') {
          h = Math.imul(h ^ HASH_STRING_UNSET, FNV_PRIME);
          continue;
        }
        h = Math.imul(h ^ value.length, FNV_PRIME);
        for (let i = 0; i < value.length; i++) {
          h = Math.imul(h ^ value.charCodeAt(i), FNV_PRIME);
        }
      }
    }
    return (h >>> 0).toString(36);
  }

  addPoint(point: Point): void {
    this.points.push(point);
  }

  containsPoint(point: Point): Point | undefined {
    return this.points.find((p) => p.equals(point));
  }

  tryAddPoint(point: Point): boolean {
    if (!this.containsPoint(point)) {
      this.addPoint(point);
      return true;
    }
    return false;
  }

  removePoint(point: Point): void {
    const segments = this.getSegmentsWithPoint(point);
    for (let segment of segments) {
      this.removeSegment(segment);
    }
    this.points.splice(this.points.indexOf(point), 1);
  }

  getSegmentsWithPoint(point: Point): Segment[] {
    return this.segments.filter((segment) => segment.includes(point));
  }

  getSegmentsLeavingFromPoint(point: Point): Segment[] {
    return this.segments.filter((segment) =>
      segment.oneWay ? segment.p1.equals(point) : segment.includes(point),
    );
  }

  addSegment(segment: Segment): void {
    this.segments.push(segment);
  }

  containsSegment(segment: Segment): Segment | undefined {
    return this.segments.find((s) => s.equals(segment));
  }

  tryAddSegment(segment: Segment): boolean {
    if (!this.containsSegment(segment) && !segment.p1.equals(segment.p2)) {
      this.addSegment(segment);
      return true;
    }
    return false;
  }

  removeSegment(segment: Segment): void {
    const idx = this.segments.indexOf(segment);
    if (idx >= 0) this.segments.splice(idx, 1);
  }

  /**
   * Shortest route along the graph between the points on it nearest to `start`
   * and `end`, as a chain of fresh segments. One-way segments are only followed
   * p1 → p2. Returns `[]` when `end` cannot be reached from `start`.
   *
   * Reads the graph only: the projected endpoints and the split halves of the
   * segments they land on exist just in the per-call routing index.
   */
  getShortestPath(start: Point, end: Point): Segment[] {
    const startSeg = getNearestSegment(start, this.segments)!;
    const endSeg = getNearestSegment(end, this.segments)!;

    const { point: projStart } = startSeg.projectPoint(start);
    const { point: projEnd } = endSeg.projectPoint(end);

    const tempSegments = [
      new Segment(startSeg.p1, projStart, startSeg.oneWay),
      new Segment(projStart, startSeg.p2, startSeg.oneWay),
      new Segment(endSeg.p1, projEnd, endSeg.oneWay),
      new Segment(projEnd, endSeg.p2, endSeg.oneWay),
    ];

    if (startSeg.equals(endSeg)) {
      tempSegments.push(new Segment(projStart, projEnd));
    }

    const path = this.#findShortestPath(projStart, projEnd, tempSegments);

    const segments = [];
    for (let i = 1; i < path.length; i++) {
      segments.push(new Segment(path[i - 1], path[i]));
    }

    return segments;
  }

  /**
   * Dijkstra over an adjacency index built once per call, with a binary heap
   * as the frontier: O((V + E) log V) instead of the former O(V² + V·E) rescan
   * of every point and segment per step.
   *
   * Nodes are exact `"x,y"` coordinates (`Point.equals` is an exact x/y
   * compare, so this matches the equality the old scan used). The index is NOT
   * cached on the instance: `points` / `segments` are public arrays that the
   * editors mutate in place, and nothing signals a change.
   */
  #findShortestPath(
    start: Point,
    end: Point,
    extraSegments: Segment[],
  ): Point[] {
    const nodeByKey = new Map<string, number>();
    const nodePoints: Point[] = [];
    const adjacency: RouteEdge[][] = [];
    const nodeOf = (point: Point): number => {
      const key = `${point.x},${point.y}`;
      let node = nodeByKey.get(key);
      if (node === undefined) {
        node = nodePoints.length;
        nodeByKey.set(key, node);
        nodePoints.push(point);
        adjacency.push([]);
      }
      return node;
    };

    // Node ids follow the order the old linear scan walked — the graph's
    // points, then the projected start and end — because equal-distance
    // candidates are settled lowest id first (see the heap comparator), which
    // decides which of several equally short routes is returned.
    for (const point of this.points) nodeOf(point);
    const startNode = nodeOf(start);
    const endNode = nodeOf(end);
    // The route starts and ends on the projected points themselves, even where
    // one coincides with a graph vertex.
    nodePoints[startNode] = start;
    nodePoints[endNode] = end;

    // The projected point coincides with the other one: a single zero-length
    // hop, as before.
    if (startNode === endNode) return [start, end];

    const addEdges = (segment: Segment): void => {
      const from = nodeOf(segment.p1);
      const to = nodeOf(segment.p2);
      if (from === to) return;
      const length = segment.length();
      adjacency[from].push({ to, length });
      // Mirrors `getSegmentsLeavingFromPoint`: a one-way segment leaves only
      // from its p1.
      if (!segment.oneWay) adjacency[to].push({ to: from, length });
    };
    for (const segment of this.segments) addEdges(segment);
    for (const segment of extraSegments) addEdges(segment);

    const nodeCount = nodePoints.length;
    const distances = new Float64Array(nodeCount).fill(Infinity);
    const previous = new Int32Array(nodeCount).fill(-1);
    const settled = new Uint8Array(nodeCount);
    // Entries are never updated in place: a shorter route pushes a new entry
    // and the stale one is skipped when popped (its node is already settled).
    const frontier = new MinHeap<RouteCandidate>(
      (a, b) => a.distance - b.distance || a.node - b.node,
    );
    distances[startNode] = 0;
    frontier.push({ node: startNode, distance: 0 });

    while (frontier.size > 0) {
      const { node } = frontier.pop()!;
      if (settled[node]) continue;
      settled[node] = 1;
      if (node === endNode) break;
      for (const edge of adjacency[node]) {
        const distance = distances[node] + edge.length;
        if (distance < distances[edge.to]) {
          distances[edge.to] = distance;
          previous[edge.to] = node;
          frontier.push({ node: edge.to, distance });
        }
      }
    }

    if (!settled[endNode]) return [];

    const path: Point[] = [];
    for (let node = endNode; node !== -1; node = previous[node]) {
      path.push(nodePoints[node]);
    }
    return path.reverse();
  }

  dispose(): void {
    // re instantiated the same reference
    this.points.length = 0;
    this.segments.length = 0;
  }
}
