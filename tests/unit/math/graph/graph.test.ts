import { describe, it, expect, vi } from 'vitest';
import { Point } from '../../../../ts/math/primitives/point.js';
import { Segment } from '../../../../ts/math/primitives/segment.js';
import { Graph } from '../../../../ts/math/graph/graph.js';
import { MinHeap } from '../../../../ts/math/minHeap.js';

function makeSimpleGraph(): Graph {
  const p1 = new Point(0, 0);
  const p2 = new Point(100, 0);
  const p3 = new Point(100, 100);
  const p4 = new Point(0, 100);
  const graph = new Graph(
    [p1, p2, p3, p4],
    [
      new Segment(p1, p2),
      new Segment(p2, p3),
      new Segment(p3, p4),
      new Segment(p4, p1),
    ],
  );
  return graph;
}

describe('Graph', () => {
  it('creates an empty graph', () => {
    const graph = new Graph();
    expect(graph.points).toEqual([]);
    expect(graph.segments).toEqual([]);
  });

  it('creates a graph with points and segments', () => {
    const p = new Point(0, 0);
    const graph = new Graph([p], []);
    expect(graph.points).toHaveLength(1);
    expect(graph.segments).toHaveLength(0);
  });

  describe('static load', () => {
    it('reconstructs a graph from plain data', () => {
      const seg = new Segment(new Point(10, 0), new Point(20, 0));
      const info = new Graph([new Point(10, 0), new Point(20, 0)], [seg]);
      const loaded = Graph.load(info);
      expect(loaded.points).toHaveLength(2);
      expect(loaded.segments).toHaveLength(1);
      expect(loaded.points[0].x).toBe(10);
    });
  });

  describe('hash', () => {
    it('returns the same hash for identical graphs', () => {
      const a = makeSimpleGraph();
      const b = makeSimpleGraph();
      expect(a.hash()).toBe(b.hash());
    });

    it('returns different hashes for different graphs', () => {
      const a = makeSimpleGraph();
      const b = new Graph();
      expect(a.hash()).not.toBe(b.hash());
    });

    it('changes when a segment maxSpeed changes (geometry unchanged)', () => {
      const p1 = new Point(0, 0);
      const p2 = new Point(100, 0);
      const a = new Graph(
        [p1, p2],
        [new Segment(p1, p2, false, false, { maxSpeed: 50 })],
      );
      const b = new Graph(
        [p1, p2],
        [new Segment(p1, p2, false, false, { maxSpeed: 30 })],
      );
      expect(a.hash()).not.toBe(b.hash());
    });

    it('changes when a segment name changes (geometry unchanged)', () => {
      const p1 = new Point(0, 0);
      const p2 = new Point(100, 0);
      const a = new Graph(
        [p1, p2],
        [new Segment(p1, p2, false, false, { name: 'Main St' })],
      );
      const b = new Graph(
        [p1, p2],
        [new Segment(p1, p2, false, false, { name: 'Oak Ave' })],
      );
      expect(a.hash()).not.toBe(b.hash());
    });

    it('changes when a segment gains or loses metadata', () => {
      const p1 = new Point(0, 0);
      const p2 = new Point(100, 0);
      const plain = new Graph([p1, p2], [new Segment(p1, p2)]);
      const named = new Graph(
        [p1, p2],
        [new Segment(p1, p2, false, false, { name: 'Main St' })],
      );
      const limited = new Graph(
        [p1, p2],
        [new Segment(p1, p2, false, false, { maxSpeed: 50 })],
      );
      expect(plain.hash()).not.toBe(named.hash());
      expect(plain.hash()).not.toBe(limited.hash());
    });

    it('changes when a localized name (nameHe) changes', () => {
      const p1 = new Point(0, 0);
      const p2 = new Point(100, 0);
      const a = new Graph(
        [p1, p2],
        [new Segment(p1, p2, false, false, { name: 'Main', nameHe: 'ראשי' })],
      );
      const b = new Graph(
        [p1, p2],
        [new Segment(p1, p2, false, false, { name: 'Main', nameHe: 'שני' })],
      );
      expect(a.hash()).not.toBe(b.hash());
    });

    it('round-trips localized names through Graph.load', () => {
      const p1 = new Point(0, 0);
      const p2 = new Point(100, 0);
      const info = new Graph(
        [p1, p2],
        [
          new Segment(p1, p2, false, false, {
            name: 'Main',
            nameEn: 'Main',
            nameHe: 'ראשי',
            nameAr: 'رئيسي',
            nameRu: 'Главная',
          }),
        ],
      );
      const loaded = Graph.load(info);
      expect(loaded.segments[0].nameEn).toBe('Main');
      expect(loaded.segments[0].nameHe).toBe('ראשי');
      expect(loaded.segments[0].nameAr).toBe('رئيسي');
      expect(loaded.segments[0].nameRu).toBe('Главная');
    });

    it('changes when a parking side toggles', () => {
      const p1 = new Point(0, 0);
      const p2 = new Point(100, 0);
      const plain = new Graph([p1, p2], [new Segment(p1, p2)]);
      const right = new Graph(
        [p1, p2],
        [new Segment(p1, p2, false, false, { parkingRight: true })],
      );
      const left = new Graph(
        [p1, p2],
        [new Segment(p1, p2, false, false, { parkingLeft: true })],
      );
      expect(plain.hash()).not.toBe(right.hash());
      expect(plain.hash()).not.toBe(left.hash());
      expect(right.hash()).not.toBe(left.hash());
    });

    it('round-trips parking flags through Graph.load', () => {
      const p1 = new Point(0, 0);
      const p2 = new Point(100, 0);
      const info = new Graph(
        [p1, p2],
        [
          new Segment(p1, p2, false, false, {
            parkingLeft: true,
            parkingRight: true,
          }),
        ],
      );
      const loaded = Graph.load(info);
      expect(loaded.segments[0].parkingLeft).toBe(true);
      expect(loaded.segments[0].parkingRight).toBe(true);
    });
  });

  describe('point management', () => {
    const graph = new Graph();

    it('addPoint adds a point', () => {
      const p = new Point(5, 5);
      graph.addPoint(p);
      expect(graph.points).toContain(p);
    });

    it('containsPoint finds an existing point', () => {
      const p = new Point(5, 5);
      expect(graph.containsPoint(p)).toEqual(p);
    });

    it('containsPoint returns undefined for missing point', () => {
      expect(graph.containsPoint(new Point(99, 99))).toBeUndefined();
    });

    it('tryAddPoint adds a new point', () => {
      const p = new Point(10, 10);
      expect(graph.tryAddPoint(p)).toBe(true);
      expect(graph.points).toHaveLength(2);
    });

    it('tryAddPoint returns false for duplicate point', () => {
      const p = new Point(10, 10);
      expect(graph.tryAddPoint(p)).toBe(false);
      expect(graph.points).toHaveLength(2);
    });

    it('removePoint removes the point and its segments', () => {
      const g = makeSimpleGraph();
      const p = g.points[0];
      g.removePoint(p);
      expect(g.points).not.toContain(p);
    });
  });

  describe('segment management', () => {
    it('addSegment adds a segment', () => {
      const g = new Graph();
      const seg = new Segment(new Point(0, 0), new Point(10, 0));
      g.addSegment(seg);
      expect(g.segments).toContain(seg);
    });

    it('containsSegment finds an existing segment', () => {
      const g = makeSimpleGraph();
      const seg = g.segments[0];
      expect(g.containsSegment(seg)).toEqual(seg);
    });

    it('tryAddSegment adds a valid segment', () => {
      const g = new Graph([new Point(0, 0), new Point(10, 0)], []);
      const seg = new Segment(g.points[0], g.points[1]);
      expect(g.tryAddSegment(seg)).toBe(true);
      expect(g.segments).toHaveLength(1);
    });

    it('tryAddSegment rejects duplicate segment', () => {
      const g = makeSimpleGraph();
      const seg = g.segments[0];
      expect(g.tryAddSegment(seg)).toBe(false);
    });

    it('tryAddSegment rejects zero-length segment', () => {
      const p = new Point(5, 5);
      const g = new Graph([p], []);
      const seg = new Segment(p, p);
      expect(g.tryAddSegment(seg)).toBe(false);
    });

    it('removeSegment removes a segment', () => {
      const g = makeSimpleGraph();
      const seg = g.segments[0];
      g.removeSegment(seg);
      expect(g.segments).not.toContain(seg);
    });

    it('getSegmentsWithPoint returns incident segments', () => {
      const g = makeSimpleGraph();
      const corner = g.points[0];
      const segs = g.getSegmentsWithPoint(corner);
      expect(segs).toHaveLength(2);
    });
  });

  describe('getShortestPath', () => {
    it('finds a path between two points on the graph', () => {
      const g = makeSimpleGraph();
      const start = new Point(0, 0);
      const end = new Point(100, 100);
      const path = g.getShortestPath(start, end);
      expect(path.length).toBeGreaterThan(0);
    });

    it('returns a path with at least one segment', () => {
      const g = makeSimpleGraph();
      const path = g.getShortestPath(new Point(0, 0), new Point(50, 0));
      expect(path.length).toBeGreaterThanOrEqual(1);
    });

    /** Total length of a returned route. */
    function routeLength(path: Segment[]): number {
      return path.reduce((total, segment) => total + segment.length(), 0);
    }

    /** The route as `[x, y]` waypoints, checking each hop starts where the last ended. */
    function waypoints(path: Segment[]): number[][] {
      const out: number[][] = [];
      path.forEach((segment, i) => {
        if (i === 0) out.push([segment.p1.x, segment.p1.y]);
        else expect([segment.p1.x, segment.p1.y]).toEqual(out[out.length - 1]);
        out.push([segment.p2.x, segment.p2.y]);
      });
      return out;
    }

    /**
     * Square whose top edge (0,0) → (100,0) is one-way; the other three edges
     * are two-way.
     */
    function makeOneWaySquare(): Graph {
      const p1 = new Point(0, 0);
      const p2 = new Point(100, 0);
      const p3 = new Point(100, 100);
      const p4 = new Point(0, 100);
      return new Graph(
        [p1, p2, p3, p4],
        [
          new Segment(p1, p2, true),
          new Segment(p2, p3),
          new Segment(p3, p4),
          new Segment(p4, p1),
        ],
      );
    }

    it('routes between the projections of off-graph points', () => {
      const g = makeSimpleGraph();
      // (30, -20) projects to (30, 0) on the top edge, (120, 60) to (100, 60)
      // on the right edge.
      const path = g.getShortestPath(new Point(30, -20), new Point(120, 60));
      expect(waypoints(path)).toEqual([
        [30, 0],
        [100, 0],
        [100, 60],
      ]);
    });

    it('takes the direct hop when both points are on the same segment', () => {
      const g = makeSimpleGraph();
      const path = g.getShortestPath(new Point(20, 0), new Point(70, 0));
      expect(waypoints(path)).toEqual([
        [20, 0],
        [70, 0],
      ]);
    });

    it('leaves the points and segments arrays untouched', () => {
      const g = makeSimpleGraph();
      const points = g.points;
      const segments = g.segments;
      const pointsBefore = [...points];
      const segmentsBefore = [...segments];
      const coordsBefore = points.map((p) => [p.x, p.y]);
      const endpointsBefore = segments.map((s) => [s.p1, s.p2]);
      const hashBefore = g.hash();

      g.getShortestPath(new Point(30, -20), new Point(120, 60));

      expect(g.points).toBe(points);
      expect(g.segments).toBe(segments);
      expect(g.points).toHaveLength(pointsBefore.length);
      expect(g.segments).toHaveLength(segmentsBefore.length);
      g.points.forEach((p, i) => expect(p).toBe(pointsBefore[i]));
      g.segments.forEach((s, i) => {
        expect(s).toBe(segmentsBefore[i]);
        expect(s.p1).toBe(endpointsBefore[i][0]);
        expect(s.p2).toBe(endpointsBefore[i][1]);
      });
      expect(g.points.map((p) => [p.x, p.y])).toEqual(coordsBefore);
      expect(g.hash()).toBe(hashBefore);
    });

    it('leaves no bookkeeping properties on any point', () => {
      const g = makeSimpleGraph();
      const start = new Point(30, -20);
      const end = new Point(120, 60);
      const keysBefore = Object.keys(g.points[0]);

      const path = g.getShortestPath(start, end);

      const touched = [
        start,
        end,
        ...g.points,
        ...g.segments.flatMap((s) => [s.p1, s.p2]),
        ...path.flatMap((s) => [s.p1, s.p2]),
      ];
      for (const point of touched) {
        expect('distance' in point).toBe(false);
        expect('visited' in point).toBe(false);
        expect('previous' in point).toBe(false);
        expect(Object.keys(point)).toEqual(keysBefore);
      }
    });

    it('does not move the points it was given', () => {
      const g = makeSimpleGraph();
      const start = new Point(30, -20);
      const end = new Point(120, 60);
      g.getShortestPath(start, end);
      expect([start.x, start.y]).toEqual([30, -20]);
      expect([end.x, end.y]).toEqual([120, 60]);
    });

    it('follows a one-way segment in its direction', () => {
      const g = makeOneWaySquare();
      // Left edge → corner (0,0) → along the one-way top edge.
      const path = g.getShortestPath(new Point(0, 10), new Point(90, 0));
      expect(waypoints(path)).toEqual([
        [0, 10],
        [0, 0],
        [90, 0],
      ]);
    });

    it('does not traverse a one-way segment backwards', () => {
      const g = makeOneWaySquare();
      // Against the one-way the trip would be 100 px; the legal route goes
      // forward to (100,0) and around the other three edges.
      const path = g.getShortestPath(new Point(90, 0), new Point(0, 10));
      expect(waypoints(path)).toEqual([
        [90, 0],
        [100, 0],
        [100, 100],
        [0, 100],
        [0, 10],
      ]);
      expect(routeLength(path)).toBe(300);
    });

    it('returns [] when the target is on a disconnected part of the graph', () => {
      const a = new Point(0, 0);
      const b = new Point(100, 0);
      const c = new Point(0, 500);
      const d = new Point(100, 500);
      const g = new Graph([a, b, c, d], [new Segment(a, b), new Segment(c, d)]);
      expect(g.getShortestPath(new Point(50, 0), new Point(50, 500))).toEqual(
        [],
      );
    });

    it('returns [] when only one-way segments point away from the target', () => {
      const a = new Point(0, 0);
      const b = new Point(100, 0);
      const c = new Point(200, 0);
      const g = new Graph(
        [a, b, c],
        [new Segment(a, b, true), new Segment(b, c, true)],
      );
      // Downstream works, upstream has no route at all.
      expect(
        waypoints(g.getShortestPath(new Point(50, 0), new Point(150, 0))),
      ).toEqual([
        [50, 0],
        [100, 0],
        [150, 0],
      ]);
      expect(g.getShortestPath(new Point(150, 0), new Point(50, 0))).toEqual(
        [],
      );
    });

    it('breaks ties between equally short routes by point order', () => {
      // s — a splits into two equal branches (via b1 or b2) that rejoin at c — t.
      const build = (b1First: boolean): Graph => {
        const s = new Point(0, 0);
        const a = new Point(100, 0);
        const b1 = new Point(200, -100);
        const b2 = new Point(200, 100);
        const c = new Point(300, 0);
        const t = new Point(400, 0);
        return new Graph(
          b1First ? [s, a, b1, b2, c, t] : [s, a, b2, b1, c, t],
          [
            new Segment(s, a),
            new Segment(a, b1),
            new Segment(a, b2),
            new Segment(b1, c),
            new Segment(b2, c),
            new Segment(c, t),
          ],
        );
      };
      const start = new Point(50, 0);
      const end = new Point(350, 0);

      // The branch whose point comes first in `graph.points` wins — the same
      // choice the previous linear-scan implementation made.
      expect(waypoints(build(true).getShortestPath(start, end))[2]).toEqual([
        200, -100,
      ]);
      expect(waypoints(build(false).getShortestPath(start, end))[2]).toEqual([
        200, 100,
      ]);
      // Same input, same answer.
      expect(waypoints(build(true).getShortestPath(start, end))).toEqual(
        waypoints(build(true).getShortestPath(start, end)),
      );
    });

    it('matches a brute-force shortest distance for every pair of vertices', () => {
      // Hand-built network: a 3-4-5 lattice with diagonals, two one-way
      // streets, and an island (g–h) no road reaches.
      const a = new Point(0, 0);
      const b = new Point(300, 0);
      const c = new Point(600, 0);
      const d = new Point(0, 400);
      const e = new Point(300, 400);
      const f = new Point(600, 400);
      const g = new Point(2000, 2000);
      const h = new Point(2300, 2400);
      const vertices = [a, b, c, d, e, f, g, h];
      const segments = [
        new Segment(a, b),
        new Segment(b, c, true), // one-way b → c
        new Segment(a, d),
        new Segment(b, e),
        new Segment(c, f),
        new Segment(d, e),
        new Segment(f, e, true), // one-way f → e
        new Segment(a, e), // diagonal, 500
        new Segment(e, c), // diagonal, 500
        new Segment(g, h), // island, 500
      ];
      const graph = new Graph(vertices, segments);

      // Floyd–Warshall over the vertices, honouring the one-way segments.
      const n = vertices.length;
      const best = vertices.map((_, i) =>
        vertices.map((__, j) => (i === j ? 0 : Infinity)),
      );
      for (const segment of segments) {
        const i = vertices.indexOf(segment.p1);
        const j = vertices.indexOf(segment.p2);
        best[i][j] = Math.min(best[i][j], segment.length());
        if (!segment.oneWay)
          best[j][i] = Math.min(best[j][i], segment.length());
      }
      for (let k = 0; k < n; k++) {
        for (let i = 0; i < n; i++) {
          for (let j = 0; j < n; j++) {
            best[i][j] = Math.min(best[i][j], best[i][k] + best[k][j]);
          }
        }
      }
      // The test graph really exercises both outcomes.
      expect(best[0][5]).toBe(1000); // a → f
      expect(best[2][1]).toBe(900); // c → b: 300 against the one-way, 900 round it
      expect(best[0][6]).toBe(Infinity); // a → island

      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          if (i === j) continue;
          const path = graph.getShortestPath(
            new Point(vertices[i].x, vertices[i].y),
            new Point(vertices[j].x, vertices[j].y),
          );
          const label = `vertex ${i} → vertex ${j}`;
          if (best[i][j] === Infinity) {
            expect(path, label).toEqual([]);
            continue;
          }
          expect(routeLength(path), label).toBeCloseTo(best[i][j], 6);
          const route = waypoints(path);
          expect(route[0][0], label).toBeCloseTo(vertices[i].x, 6);
          expect(route[0][1], label).toBeCloseTo(vertices[i].y, 6);
          expect(route[route.length - 1][0], label).toBeCloseTo(
            vertices[j].x,
            6,
          );
          expect(route[route.length - 1][1], label).toBeCloseTo(
            vertices[j].y,
            6,
          );
        }
      }
    });

    it('does a near-linear amount of queue work as the graph grows', () => {
      /** k×k two-way grid, 100 px apart. */
      const makeGrid = (k: number): Graph => {
        const points: Point[] = [];
        for (let row = 0; row < k; row++) {
          for (let col = 0; col < k; col++) {
            points.push(new Point(col * 100, row * 100));
          }
        }
        const segments: Segment[] = [];
        for (let row = 0; row < k; row++) {
          for (let col = 0; col < k; col++) {
            const here = points[row * k + col];
            if (col + 1 < k) {
              segments.push(new Segment(here, points[row * k + col + 1]));
            }
            if (row + 1 < k) {
              segments.push(new Segment(here, points[(row + 1) * k + col]));
            }
          }
        }
        return new Graph(points, segments);
      };
      /** Heap pushes + pops for a corner-to-corner route. */
      const queueOps = (k: number): { ops: number; segments: number } => {
        const graph = makeGrid(k);
        const push = vi.spyOn(MinHeap.prototype, 'push');
        const pop = vi.spyOn(MinHeap.prototype, 'pop');
        const path = graph.getShortestPath(
          new Point(10, 0),
          new Point((k - 1) * 100 - 10, (k - 1) * 100),
        );
        const ops = push.mock.calls.length + pop.mock.calls.length;
        push.mockRestore();
        pop.mockRestore();
        expect(routeLength(path)).toBe(2 * (k - 1) * 100 - 20);
        return { ops, segments: graph.segments.length };
      };

      const small = queueOps(8);
      const large = queueOps(16);
      const sizeRatio = large.segments / small.segments; // ~4.3
      expect(small.ops).toBeGreaterThan(0);
      // Each directed edge queues at most one candidate, popped at most once.
      expect(large.ops).toBeLessThanOrEqual(2 * (2 * large.segments + 9));
      // Linear growth is ~sizeRatio; the old all-points rescan was its square.
      expect(large.ops / small.ops).toBeLessThanOrEqual(sizeRatio * 2);
    });
  });

  describe('dispose', () => {
    it('clears all points and segments', () => {
      const g = makeSimpleGraph();
      g.dispose();
      expect(g.points).toHaveLength(0);
      expect(g.segments).toHaveLength(0);
    });
  });
});

describe('Graph.hash — every field that cached output depends on', () => {
  function hashWith(meta: ConstructorParameters<typeof Segment>[4]): string {
    const p1 = new Point(0, 0);
    const p2 = new Point(100, 0);
    return new Graph(
      [p1, p2],
      [new Segment(p1, p2, false, false, meta)],
    ).hash();
  }

  it('changes when the road type changes (tier order, shields, exit signs)', () => {
    expect(hashWith({ highwayType: 'residential' })).not.toBe(
      hashWith({ highwayType: 'primary' }),
    );
    expect(hashWith({})).not.toBe(hashWith({ highwayType: 'residential' }));
  });

  it('changes when lanes or layer change', () => {
    expect(hashWith({ lanes: 2 })).not.toBe(hashWith({ lanes: 3 }));
    expect(hashWith({ layer: 0 })).not.toBe(hashWith({ layer: 1 }));
    expect(hashWith({ layer: 0 })).not.toBe(hashWith({ layer: -1 }));
  });

  // Regression: `layer` used to be shifted into the flags word, where a
  // negative value sign-extended over the flags above it.
  it.each([-1, -2, 0, 1, 5])(
    'still sees every flag toggle on a segment with layer %i',
    (layer) => {
      const base = hashWith({ layer });
      const toggles = [
        { bridge: true },
        { laneMarkings: false },
        { roundabout: true },
        { parkingLeft: true },
        { parkingRight: true },
      ];
      const hashes = toggles.map((t) => hashWith({ layer, ...t }));
      for (const h of hashes) expect(h).not.toBe(base);
      expect(new Set(hashes).size).toBe(toggles.length);
    },
  );

  it('does not confuse a wide road with a flag', () => {
    // 16 lanes used to collide with the bridge bit.
    expect(hashWith({ lanes: 16 })).not.toBe(
      hashWith({ lanes: 0, bridge: true }),
    );
  });
});

describe('Graph.load endpoint resolution', () => {
  it('links segments to the loaded point instances', () => {
    const loaded = Graph.load(makeSimpleGraph());
    for (const seg of loaded.segments) {
      expect(loaded.points).toContain(seg.p1);
      expect(loaded.points).toContain(seg.p2);
    }
    expect(loaded.segments[0].p2).toBe(loaded.segments[1].p1);
    expect(loaded.hash()).toBe(makeSimpleGraph().hash());
  });

  it('resolves duplicate coordinates to the first matching point', () => {
    const a = new Point(0, 0);
    const b = new Point(100, 0);
    const info = new Graph([a, b, new Point(0, 0)], [new Segment(a, b)]);
    const loaded = Graph.load(info);
    expect(loaded.segments[0].p1).toBe(loaded.points[0]);
    expect(loaded.segments[0].p1).not.toBe(loaded.points[2]);
  });

  it('survives a JSON round trip with fractional and negative coordinates', () => {
    const a = new Point(-12.5, 0.1 + 0.2);
    const b = new Point(1e7, -3.25);
    const info = JSON.parse(
      JSON.stringify(new Graph([a, b], [new Segment(a, b, true)])),
    ) as Graph;
    const loaded = Graph.load(info);
    expect(loaded.segments[0].p1).toBe(loaded.points[0]);
    expect(loaded.segments[0].p2).toBe(loaded.points[1]);
    expect(loaded.segments[0].oneWay).toBe(true);
  });

  // Complexity guard: endpoint lookup must not be a pairwise Point.equals
  // scan (it was O(segments × points) and froze large worlds on load).
  it('does not compare points pairwise', () => {
    const n = 200;
    const points = Array.from({ length: n }, (_, i) => new Point(i * 10, 0));
    const segments = points.slice(1).map((p, i) => new Segment(points[i], p));
    const info = new Graph(points, segments);

    const equals = vi.spyOn(Point.prototype, 'equals');
    const loaded = Graph.load(info);
    const calls = equals.mock.calls.length;
    equals.mockRestore();

    expect(loaded.segments).toHaveLength(n - 1);
    expect(calls).toBe(0);
  });
});

describe('Graph edge cases', () => {
  it('load with duplicate points preserves duplicates', () => {
    const info = new Graph(
      [new Point(0, 0), new Point(100, 0), new Point(0, 0)],
      [],
    );
    const loaded = Graph.load(info);
    expect(loaded.points.length).toBe(3);
  });

  it('tryAddSegment with matching coordinates returns false', () => {
    const g = makeSimpleGraph();
    const seg = new Segment(new Point(0, 0), new Point(100, 0));
    expect(g.tryAddSegment(seg)).toBe(false);
  });

  it('removeSegment that does not exist is no-op', () => {
    const g = makeSimpleGraph();
    const initialCount = g.segments.length;
    const nonExistent = new Segment(new Point(999, 999), new Point(1000, 1000));
    g.removeSegment(nonExistent);
    expect(g.segments.length).toBe(initialCount);
  });

  it('load null/undefined data throws', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(() => Graph.load(null as any)).toThrow();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(() => Graph.load(undefined as any)).toThrow();
  });
});
