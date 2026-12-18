import { Point } from '../primitives/point.js';
import { Segment } from '../primitives/segment.js';
import { getNearestSegment } from '../utils.js';

type ShortestPathPoint = Point & {
  distance: number;
  visited: boolean;
  previous: ShortestPathPoint;
};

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

    // Run Dijkstra on a temporary augmented graph instead of mutating the real
    // one. Reassigning fresh arrays (rather than push/removePoint) avoids a bug
    // where a projected point that coincides with an existing vertex would,
    // on removePoint, delete the REAL segments touching that vertex (equals-
    // based matching). Restoring the original arrays guarantees no corruption.
    const savedPoints = this.points;
    const savedSegments = this.segments;
    this.points = [...savedPoints, projStart, projEnd];
    this.segments = [...savedSegments, ...tempSegments];

    const path = this.#getShortestPath(projStart, projEnd);

    this.points = savedPoints;
    this.segments = savedSegments;

    const segments = [];
    for (let i = 1; i < path.length; i++) {
      segments.push(new Segment(path[i - 1], path[i]));
    }

    return segments;
  }

  #getShortestPath(start: Point, end: Point): Point[] {
    for (const point of this.points as ShortestPathPoint[]) {
      point.distance = Number.MAX_SAFE_INTEGER;
      point.visited = false;
    }

    let currentPoint: ShortestPathPoint = start as ShortestPathPoint;
    currentPoint.distance = 0;

    while (!(end as ShortestPathPoint).visited) {
      const segments = this.getSegmentsLeavingFromPoint(currentPoint);
      for (let segment of segments) {
        const otherPoint = segment.p1.equals(currentPoint)
          ? (segment.p2 as ShortestPathPoint)
          : (segment.p1 as ShortestPathPoint);
        if (currentPoint.distance + segment.length() < otherPoint.distance) {
          otherPoint.distance = currentPoint.distance + segment.length();
          otherPoint.previous = currentPoint;
        }
      }
      currentPoint.visited = true;

      const unvisited = (this.points as ShortestPathPoint[]).filter(
        (p) => !p.visited,
      );
      const distances = unvisited.map((p) => p.distance);
      currentPoint = unvisited.find(
        (p) => p.distance === Math.min(...distances),
      )!;
      // currentPoint = unvisited.sort((a, b) =>
      //   a.distance && b.distance ? a.distance - b.distance : 0,
      // )[0];
    }

    const path: ShortestPathPoint[] = [];
    currentPoint = end as ShortestPathPoint;
    while (currentPoint) {
      path.unshift(currentPoint);
      currentPoint = currentPoint.previous;
    }

    for (const point of this.points as ShortestPathPoint[]) {
      delete (point as Partial<ShortestPathPoint>).distance;
      delete (point as Partial<ShortestPathPoint>).visited;
      delete (point as Partial<ShortestPathPoint>).previous;
    }

    return path;
  }

  dispose(): void {
    // re instantiated the same reference
    this.points.length = 0;
    this.segments.length = 0;
  }
}
