import { describe, expect, it } from 'vitest';
import { StaticIndex, type Box } from '../../../ts/math/staticIndex.js';
import { mulberry32 } from '../../../ts/math/utils.js';

interface Item {
  id: number;
  box: Box;
}

const boxOf = (item: Item, out: Box): void => {
  out.minX = item.box.minX;
  out.minY = item.box.minY;
  out.maxX = item.box.maxX;
  out.maxY = item.box.maxY;
};

/** What a query must equal: every item whose box overlaps, in list order. */
function bruteForce(items: Item[], q: Box): Item[] {
  return items.filter(
    (i) =>
      i.box.maxX >= q.minX &&
      i.box.minX <= q.maxX &&
      i.box.maxY >= q.minY &&
      i.box.minY <= q.maxY,
  );
}

function randomItems(count: number, seed: number, extent = 20000): Item[] {
  const rand = mulberry32(seed);
  const items: Item[] = [];
  for (let id = 0; id < count; id++) {
    const x = (rand() - 0.5) * extent;
    const y = (rand() - 0.5) * extent;
    // Mostly small boxes, a few long ones spanning many cells.
    const w = rand() < 0.05 ? rand() * 6000 : rand() * 300;
    const h = rand() < 0.05 ? rand() * 6000 : rand() * 300;
    items.push({ id, box: { minX: x, minY: y, maxX: x + w, maxY: y + h } });
  }
  return items;
}

describe('StaticIndex', () => {
  it('answers exactly like testing every item, in the original order', () => {
    const items = randomItems(3000, 1);
    const index = new StaticIndex(items, boxOf);
    const rand = mulberry32(2);

    for (let n = 0; n < 300; n++) {
      const x = (rand() - 0.5) * 22000;
      const y = (rand() - 0.5) * 22000;
      const half = rand() < 0.2 ? rand() * 9000 : rand() * 900;
      const q = {
        minX: x - half,
        minY: y - half,
        maxX: x + half,
        maxY: y + half,
      };

      const got = index.queryRect(q.minX, q.minY, q.maxX, q.maxY);
      expect(got.map((i) => i.id)).toEqual(
        bruteForce(items, q).map((i) => i.id),
      );
    }
  });

  it('queryIndices is ascending and matches queryRect', () => {
    const items = randomItems(500, 3);
    const index = new StaticIndex(items, boxOf);

    const indices = index.queryIndices(-3000, -3000, 3000, 3000);

    expect(indices).toEqual([...indices].sort((a, b) => a - b));
    expect(indices.map((i) => items[i])).toEqual(
      index.queryRect(-3000, -3000, 3000, 3000),
    );
    expect(indices.length).toBeGreaterThan(10);
  });

  it('a box that only touches the rectangle counts as overlapping', () => {
    const items: Item[] = [
      { id: 0, box: { minX: 0, minY: 0, maxX: 10, maxY: 10 } },
      { id: 1, box: { minX: 30.001, minY: 0, maxX: 40, maxY: 10 } },
    ];
    const index = new StaticIndex(items, boxOf);

    expect(index.queryRect(10, 10, 30, 30).map((i) => i.id)).toEqual([0]);
    expect(index.queryRect(-5, -5, 0, 0).map((i) => i.id)).toEqual([0]);
  });

  it('answers a rectangle larger than the whole world, and an unbounded one', () => {
    const items = randomItems(400, 4);
    const index = new StaticIndex(items, boxOf);

    expect(index.queryRect(-1e9, -1e9, 1e9, 1e9)).toEqual(items);
    expect(index.queryRect(-Infinity, -Infinity, Infinity, Infinity)).toEqual(
      items,
    );
    // Half the plane.
    const half = { minX: 0, minY: -Infinity, maxX: Infinity, maxY: Infinity };
    expect(index.queryRect(half.minX, half.minY, half.maxX, half.maxY)).toEqual(
      bruteForce(items, half),
    );
  });

  it('queryNear returns everything within the radius, in order', () => {
    const items = randomItems(2000, 5);
    const index = new StaticIndex(items, boxOf);
    const rand = mulberry32(6);

    for (let n = 0; n < 100; n++) {
      const x = (rand() - 0.5) * 20000;
      const y = (rand() - 0.5) * 20000;
      const r = rand() * 1500;
      const got = index.queryNear(x, y, r);

      expect(got).toEqual(
        bruteForce(items, {
          minX: x - r,
          minY: y - r,
          maxX: x + r,
          maxY: y + r,
        }),
      );
      // Every item with a corner within r of the point is among them.
      const ids = new Set(got.map((i) => i.id));
      for (const item of items) {
        if (Math.hypot(item.box.minX - x, item.box.minY - y) <= r) {
          expect(ids.has(item.id)).toBe(true);
        }
      }
    }
  });

  it('looks at a number of items that does not grow with the list', () => {
    // The same small window is asked of 1,000 and of 16,000 items spread over
    // an area that grows with the count, so the density stays the same.
    const boxReads = (count: number): number => {
      const extent = Math.sqrt(count) * 400;
      const items = randomItems(count, 7, extent).map((i) => {
        const w = Math.min(i.box.maxX - i.box.minX, 300);
        const h = Math.min(i.box.maxY - i.box.minY, 300);
        return {
          ...i,
          box: { ...i.box, maxX: i.box.minX + w, maxY: i.box.minY + h },
        };
      });
      const index = new StaticIndex(items, boxOf);
      let reads = 0;
      const watched = new Proxy(items, {
        get(target, prop, receiver) {
          if (typeof prop === 'string' && /^\d+$/.test(prop)) reads++;
          return Reflect.get(target, prop, receiver) as unknown;
        },
      });
      // Re-index over the watched list, then count what one query reads.
      const watchedIndex = new StaticIndex(watched, boxOf);
      reads = 0;
      const found = watchedIndex.queryRect(-600, -400, 600, 400);
      expect(found).toEqual(index.queryRect(-600, -400, 600, 400));
      return reads;
    };

    const small = boxReads(1000);
    const large = boxReads(16000);

    expect(small).toBeGreaterThan(0);
    // 16× the items, the same window: about the same work, not 16×.
    expect(large).toBeLessThanOrEqual(small * 3);
  });

  it('handles an empty list, an empty rectangle and items without extent', () => {
    expect(new StaticIndex<Item>([], boxOf).queryRect(0, 0, 1, 1)).toEqual([]);

    const items: Item[] = [
      { id: 0, box: { minX: 0, minY: 0, maxX: 10, maxY: 10 } },
      // An empty polygon's bounds: never found, never throws.
      {
        id: 1,
        box: {
          minX: Infinity,
          minY: Infinity,
          maxX: -Infinity,
          maxY: -Infinity,
        },
      },
    ];
    const index = new StaticIndex(items, boxOf);

    expect(index.size).toBe(2);
    expect(index.queryRect(-100, -100, 100, 100).map((i) => i.id)).toEqual([0]);
    expect(index.queryRect(5, 5, 4, 4)).toEqual([]); // inverted
    expect(index.queryRect(NaN, 0, 10, 10)).toEqual([]);
  });

  it('point items are found by a rectangle containing them', () => {
    const items: Item[] = [0, 1, 2].map((id) => ({
      id,
      box: { minX: id * 1000, minY: 0, maxX: id * 1000, maxY: 0 },
    }));
    const index = new StaticIndex(items, boxOf, 50);

    expect(index.queryRect(900, -10, 1100, 10).map((i) => i.id)).toEqual([1]);
  });
});
