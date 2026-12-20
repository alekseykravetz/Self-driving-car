/**
 * The static-geometry index of a World: `queryVisible` / `queryNear` give the
 * same items, in the same order, as scanning the lists — and `draw()` with the
 * frame's rectangle touches only what is near it.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CarRenderer } from '../../../ts/car/rendering/carRenderer.js';
import { Graph } from '../../../ts/math/graph/graph.js';
import { Point } from '../../../ts/math/primitives/point.js';
import type { VisibleWorldRect } from '../../../ts/math/primitives/rect.js';
import { Segment } from '../../../ts/math/primitives/segment.js';
import { Building } from '../../../ts/world/items/building.js';
import { Tree, buildTreePrototypes } from '../../../ts/world/items/tree.js';
import { Polygon } from '../../../ts/math/primitives/polygon.js';
import { World } from '../../../ts/world/world.js';
import {
  polygonBounds,
  segmentInView,
  WORLD_CULL_MARGIN_PX,
} from '../../../ts/world/worldViewCulling.js';
import { makeCar } from '../../helpers/makeCar.js';
import { mockCanvas2D } from '../../helpers/mockCanvas2D.js';
import { setupImageMock } from '../../helpers/setupImageMock.js';

const SPACING = 600;

/** A k×k road grid, with roads (and optionally buildings and trees). */
function makeGridWorld(k: number, items = false): World {
  const points: Point[] = [];
  for (let row = 0; row < k; row++) {
    for (let col = 0; col < k; col++) {
      points.push(new Point(col * SPACING, row * SPACING));
    }
  }
  const at = (row: number, col: number): Point => points[row * k + col];
  const segments: Segment[] = [];
  for (let row = 0; row < k; row++) {
    for (let col = 0; col < k; col++) {
      if (col + 1 < k)
        segments.push(new Segment(at(row, col), at(row, col + 1)));
      if (row + 1 < k)
        segments.push(new Segment(at(row, col), at(row + 1, col)));
    }
  }
  // No lane markings, so the only white 4 px strokes are the road borders.
  for (const seg of segments) seg.laneMarkings = false;
  // The constructor generates the roads and the buildings along them.
  const world = new World(new Graph(points, segments));
  if (!items) {
    world.buildings = [];
    return world;
  }
  // One tree in the middle of every block.
  const prototypes = buildTreePrototypes(world.treeSeed, 4);
  for (let row = 0; row + 1 < k; row++) {
    for (let col = 0; col + 1 < k; col++) {
      world.trees.push(
        new Tree(
          new Point((col + 0.5) * SPACING, (row + 0.5) * SPACING),
          world.treeSize,
          prototypes[(row + col) % 4],
          (row + col) % 4,
        ),
      );
    }
  }
  return world;
}

const rectAround = (x: number, y: number, half: number): VisibleWorldRect => ({
  minX: x - half,
  minY: y - half,
  maxX: x + half,
  maxY: y + half,
});

/** A list that counts how many of its elements are read. */
function watch<T>(list: T[]): {
  list: T[];
  reads: () => number;
  reset: () => void;
} {
  let reads = 0;
  const proxy = new Proxy(list, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && /^\d+$/.test(prop)) reads++;
      return Reflect.get(target, prop, receiver) as unknown;
    },
  });
  return {
    list: proxy,
    reads: () => reads,
    reset: () => {
      reads = 0;
    },
  };
}

beforeAll(() => {
  setupImageMock();
});

describe('World static-geometry index', () => {
  describe('queryVisible', () => {
    const world = makeGridWorld(8, true);
    const rects = [
      rectAround(0, 0, 500),
      rectAround(2100, 1500, 700),
      rectAround(4200, 4200, 250),
      rectAround(-5000, -5000, 100), // nothing there
      rectAround(2000, 2000, 50000), // everything
    ];

    it('has generated geometry to ask about', () => {
      expect(world.roadBorders.length).toBeGreaterThan(100);
      expect(world.envelopes).toHaveLength(world.graph.segments.length);
      expect(world.buildings.length).toBeGreaterThan(10);
      expect(world.trees.length).toBeGreaterThan(10);
    });

    it.each(rects)('road borders match the per-border test (%#)', (rect) => {
      expect(
        world.queryVisible('roadBorders', rect, WORLD_CULL_MARGIN_PX),
      ).toEqual(world.roadBorders.filter((s) => segmentInView(s, rect)));
    });

    it.each(rects)('graph segments match the per-segment test (%#)', (rect) => {
      expect(
        world.queryVisible('segments', rect, WORLD_CULL_MARGIN_PX),
      ).toEqual(world.graph.segments.filter((s) => segmentInView(s, rect)));
    });

    it.each(rects)('items are a superset of what overlaps (%#)', (rect) => {
      const overlaps = (poly: Polygon): boolean => {
        const b = polygonBounds(poly);
        return (
          b.maxX >= rect.minX &&
          b.minX <= rect.maxX &&
          b.maxY >= rect.minY &&
          b.minY <= rect.maxY
        );
      };
      const buildings = world.queryVisible('buildings', rect);
      const trees = world.queryVisible('trees', rect);

      for (const b of world.buildings.filter((b) => overlaps(b.base))) {
        expect(buildings).toContain(b);
      }
      for (const t of world.trees.filter((t) => overlaps(t.base))) {
        expect(trees).toContain(t);
      }
      // In list order.
      const order = buildings.map((b) => world.buildings.indexOf(b));
      expect(order).toEqual([...order].sort((a, b) => a - b));
    });
  });

  describe('queryNear', () => {
    const world = makeGridWorld(8, true);

    it('holds every item the 3D camera and the render radius would keep', () => {
      const [x, y, r] = [1900, 2300, 1000];
      const at = new Point(x, y);

      const borders = world.queryNear('roadBorders', x, y, r);
      for (const s of world.roadBorders) {
        if (s.distanceToPoint(at) <= r) expect(borders).toContain(s);
      }
      const envelopes = world.queryNear('envelopes', x, y, r);
      for (const e of world.envelopes) {
        if (e.skeleton.distanceToPoint(at) <= r) expect(envelopes).toContain(e);
      }
      const buildings = world.queryNear('buildings', x, y, r);
      for (const b of world.buildings) {
        const d = Math.hypot(b.center.x - x, b.center.y - y);
        if (d < r + b.boundingRadius) expect(buildings).toContain(b);
      }
      const trees = world.queryNear('trees', x, y, r);
      for (const t of world.trees) {
        const d = Math.hypot(t.center.x - x, t.center.y - y);
        if (d < r + t.size) expect(trees).toContain(t);
      }
      // ...and far fewer than everything.
      expect(borders.length).toBeLessThan(world.roadBorders.length / 2);
    });

    it('keeps the list order', () => {
      const near = world.queryNear('envelopes', 1000, 1000, 900);
      const order = near.map((e) => world.envelopes.indexOf(e));

      expect(order.length).toBeGreaterThan(2);
      expect(order).toEqual([...order].sort((a, b) => a - b));
    });
  });

  describe('staying current', () => {
    it('follows regenerated roads', () => {
      const world = makeGridWorld(3);
      const everywhere = rectAround(0, 0, 1e6);
      const before = world.queryVisible('roadBorders', everywhere);
      expect(before).toEqual(world.roadBorders);

      const far = new Point(9000, 9000);
      const farther = new Point(9600, 9000);
      world.graph.addPoint(far);
      world.graph.addPoint(farther);
      world.graph.addSegment(new Segment(far, farther));
      world.markGraphChanged();
      world.generate({ roads: true, buildings: false, trees: false });

      const after = world.queryVisible('roadBorders', everywhere);
      expect(after).toEqual(world.roadBorders);
      expect(after).not.toEqual(before);
      expect(
        world.queryVisible('roadBorders', rectAround(9300, 9000, 200)).length,
      ).toBeGreaterThan(0);
      expect(
        world.queryVisible('envelopes', rectAround(9300, 9000, 200)),
      ).toHaveLength(1);
    });

    it('follows a graph edited in place once the world is told', () => {
      const world = makeGridWorld(3);
      const corner = world.graph.points[0];
      const here = rectAround(0, 0, 100);
      const there = rectAround(-4000, -4000, 100);
      expect(world.queryVisible('segments', here)).toHaveLength(2);

      corner.x = -4000;
      corner.y = -4000;
      world.markGraphChanged();

      expect(world.queryVisible('segments', there)).toHaveLength(2);
    });

    it('follows replaced and emptied item lists', () => {
      const world = makeGridWorld(3);
      const here = rectAround(100, 100, 300);
      expect(world.queryVisible('buildings', here)).toEqual([]);

      const building = new Building(
        new Polygon([
          new Point(50, 50),
          new Point(150, 50),
          new Point(150, 150),
          new Point(50, 150),
        ]),
      );
      world.buildings = [building];
      expect(world.queryVisible('buildings', here)).toEqual([building]);

      world.buildings.push(building);
      expect(world.queryVisible('buildings', here)).toHaveLength(2);

      world.buildings = [];
      expect(world.queryVisible('buildings', here)).toEqual([]);
    });
  });

  describe('draw() with the frame rectangle', () => {
    /** Border strokes: white, 4 wide. */
    function borderStrokes(world: World, rect?: VisibleWorldRect): number {
      const { ctx, calls } = mockCanvas2D();
      let borders = 0;
      const live = ctx as unknown as { strokeStyle: string; lineWidth: number };
      const strokes = (): number =>
        calls.filter((c) => c.method === 'stroke').length;
      // Count strokes issued while the border style is set.
      const original = ctx.stroke.bind(ctx);
      (ctx as unknown as { stroke: () => void }).stroke = () => {
        if (live.strokeStyle === 'white' && live.lineWidth === 4) borders++;
        original();
      };
      world.draw(ctx, {
        viewPoint: new Point(0, 0),
        screenBounds: rect,
        layers: { buildings: false, trees: false },
      });
      expect(strokes()).toBeGreaterThan(0);
      return borders;
    }

    it('strokes exactly the borders near the rectangle', () => {
      const world = makeGridWorld(8);
      const rect = rectAround(1200, 1200, 400);
      const expected = world.roadBorders.filter((s) =>
        segmentInView(s, rect),
      ).length;

      expect(expected).toBeGreaterThan(0);
      expect(expected).toBeLessThan(world.roadBorders.length / 2);
      expect(borderStrokes(world, rect)).toBe(expected);
      expect(borderStrokes(world)).toBe(world.roadBorders.length);
    });

    it('reads only the nearby borders and segments of a large world', () => {
      const readsPerFrame = (
        k: number,
      ): { borders: number; segments: number } => {
        const world = makeGridWorld(k);
        const borders = watch(world.roadBorders);
        const segments = watch(world.graph.segments);
        world.roadBorders = borders.list;
        world.graph.segments = segments.list;
        const draw = (): void =>
          world.draw(mockCanvas2D().ctx, {
            viewPoint: new Point(900, 900),
            screenBounds: rectAround(900, 900, 500),
            layers: { buildings: false, trees: false },
          });
        draw(); // builds the index (reads everything, once)
        borders.reset();
        segments.reset();
        draw();
        return { borders: borders.reads(), segments: segments.reads() };
      };

      const small = readsPerFrame(6);
      const large = readsPerFrame(14); // ~5.8× the roads

      expect(small.borders).toBeGreaterThan(0);
      expect(small.segments).toBeGreaterThan(0);
      // The same window over a world almost six times the size: the same work.
      expect(large.borders).toBeLessThanOrEqual(small.borders * 1.5);
      expect(large.segments).toBeLessThanOrEqual(small.segments * 1.5);
    });

    it('outlines only the item placeholders in the frame', () => {
      const world = makeGridWorld(8, true);
      const outlineCalls = (rect?: VisibleWorldRect): number => {
        const { ctx, calls } = mockCanvas2D();
        world.draw(ctx, {
          viewPoint: new Point(0, 0),
          screenBounds: rect,
          renderRadius: 1,
          layers: {
            roads: false,
            markings: false,
            corridors: false,
            buildings: false,
            trees: false,
            itemBases: true,
          },
        });
        return calls.filter((c) => c.method === 'fill').length;
      };
      const rect = rectAround(1500, 1500, 500);
      const inFrame =
        world.queryVisible('buildings', rect).length +
        world.queryVisible('trees', rect).length;

      expect(outlineCalls()).toBe(world.buildings.length + world.trees.length);
      expect(outlineCalls(rect)).toBe(inFrame);
      expect(inFrame).toBeGreaterThan(0);
      expect(inFrame).toBeLessThan(
        (world.buildings.length + world.trees.length) / 2,
      );
    });

    it('skips cars outside the frame, never the highlighted one', () => {
      const world = makeGridWorld(3);
      const rect = rectAround(0, 0, 400);
      // Cars are drawn from plain data by the shared renderer: record which
      // car each draw call was for.
      const drawn: string[] = [];
      const drawSpy = vi
        .spyOn(CarRenderer.prototype, 'draw')
        .mockImplementation((_ctx, data) => {
          drawn.push(data.name ?? '');
        });
      const car = (name: string, x: number, y: number) => {
        const c = makeCar({ x, y, controlType: 'AI' });
        c.name = name;
        return c;
      };
      const options = {
        viewPoint: new Point(0, 0),
        layers: { roads: false, buildings: false, trees: false },
        cars: [
          car('inside', 100, -100),
          car('in the margin', 400 + WORLD_CULL_MARGIN_PX - 1, 0),
          car('outside', 400 + WORLD_CULL_MARGIN_PX + 1, 0),
        ],
        bestCar: car('best, far away', 90000, 90000),
      };

      world.draw(mockCanvas2D().ctx, { ...options, screenBounds: rect });
      expect(drawn).toEqual(['inside', 'in the margin', 'best, far away']);

      drawn.length = 0;
      world.draw(mockCanvas2D().ctx, options);
      expect(drawn).toEqual([
        'inside',
        'in the margin',
        'outside',
        'best, far away',
      ]);
      drawSpy.mockRestore();
    });
  });
});
