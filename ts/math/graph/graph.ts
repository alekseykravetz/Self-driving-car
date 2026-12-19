import { MinHeap } from '../minHeap.js';
import { Point } from '../primitives/point.js';
import { Segment } from '../primitives/segment.js';
import { getNearestSegment } from '../utils.js';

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

  static load(info: Graph): Graph {
    const points = info.points.map((i) => new Point(i.x, i.y));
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
    const pointAt = (p: { x: number; y: number }): Point =>
      pointByCoord.get(`${p.x},${p.y}`)!;
    const segments = info.segments.map(
      (i) => new Segment(pointAt(i.p1), pointAt(i.p2), i.oneWay, i.separated),
    );
    info.segments.forEach((s, idx) => {
      segments[idx].highwayType = s.highwayType;
      segments[idx].name = s.name;
      segments[idx].lanes = s.lanes;
      segments[idx].surface = s.surface;
      segments[idx].maxSpeed = s.maxSpeed;
      segments[idx].ref = s.ref;
      segments[idx].destination = s.destination;
      segments[idx].destinationRef = s.destinationRef;
      segments[idx].bridge = s.bridge;
      segments[idx].layer = s.layer;
      segments[idx].laneMarkings = s.laneMarkings;
      segments[idx].roundabout = s.roundabout;
      segments[idx].nameEn = s.nameEn;
      segments[idx].nameHe = s.nameHe;
      segments[idx].nameAr = s.nameAr;
      segments[idx].nameRu = s.nameRu;
      segments[idx].maxspeedType = s.maxspeedType;
      segments[idx].parkingLeft = s.parkingLeft;
      segments[idx].parkingRight = s.parkingRight;
    });
    return new Graph(points, segments);
  }

  /**
   * Cheap change-detection signature. Folds point coordinates, segment
   * endpoints/flags, lane count, layer, and the OSM metadata that derived
   * output depends on (`highwayType`, `name`, `maxSpeed`, …) into a 32-bit
   * hash (FNV-1a style), so metadata edits also invalidate derived caches
   * (e.g. road signage placement). Runs every frame in the editor, so it
   * deliberately avoids `JSON.stringify` — on large worlds that allocated a
   * multi-megabyte string per frame and dominated the frame budget.
   */
  hash(): string {
    let h = 2166136261;
    const mix = (n: number): void => {
      h ^= n | 0;
      h = Math.imul(h, 16777619);
    };
    mix(this.points.length);
    for (const p of this.points) {
      mix(p.x * 1000);
      mix(p.y * 1000);
    }
    mix(this.segments.length);
    for (const s of this.segments) {
      mix(s.p1.x * 1000);
      mix(s.p1.y * 1000);
      mix(s.p2.x * 1000);
      mix(s.p2.y * 1000);
      // Boolean flags only. `lanes` and `layer` are mixed as their own terms:
      // packed into this word, a negative `layer` (tunnels) sign-extended over
      // every higher bit and hid the laneMarkings/roundabout/parking flags.
      const hFlags =
        (s.oneWay ? 1 : 0) |
        (s.separated ? 2 : 0) |
        (s.bridge ? 4 : 0) |
        (s.laneMarkings === false ? 8 : 0) |
        (s.roundabout ? 16 : 0) |
        (s.parkingLeft ? 32 : 0) |
        (s.parkingRight ? 64 : 0);
      mix(hFlags);
      mix(s.lanes ?? 2);
      mix(s.layer ?? 0);
      // Metadata: maxSpeed scaled to preserve one decimal; name folded per
      // char with a trailing 0 separating named/unnamed and delimiting names.
      mix(((s.maxSpeed ?? 0) * 10) | 0);
      if (s.name) {
        for (let i = 0; i < s.name.length; i++) mix(s.name.charCodeAt(i));
      }
      mix(0);
      // New OSM metadata: per-char folding of string fields (only when
      // defined) so metadata edits invalidate derived signage caches.
      // `highwayType` drives the tier draw order, shield colours and exit-sign
      // placement, all of which are cached by this hash.
      for (const fld of [
        s.highwayType,
        s.ref,
        s.destination,
        s.destinationRef,
        s.nameEn,
        s.nameHe,
        s.nameAr,
        s.nameRu,
        s.maxspeedType,
      ]) {
        if (fld) {
          for (let i = 0; i < fld.length; i++) mix(fld.charCodeAt(i));
        }
        mix(0);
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
