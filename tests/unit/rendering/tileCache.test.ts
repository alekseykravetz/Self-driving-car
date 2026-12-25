import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VisibleWorldRect } from '../../../ts/math/primitives/rect.js';
import { TileCache } from '../../../ts/rendering/tileCache.js';
import { mockCanvas2D } from '../../helpers/mockCanvas2D.js';

/** 1000 × 500 screen pixels around a place of the world. */
const viewAt = (x: number, y: number, zoom: number): VisibleWorldRect => ({
  minX: x - 500 * zoom,
  maxX: x + 500 * zoom,
  minY: y - 250 * zoom,
  maxY: y + 250 * zoom,
});

describe('TileCache', () => {
  let made: { rect: VisibleWorldRect; zoom: number }[];
  let tiles: TileCache;
  let clock = 0;
  const screen = mockCanvas2D();
  const copies = (): number[][] =>
    screen.calls
      .filter(({ method }) => method === 'drawImage')
      .map(({ args }) => args.slice(1) as number[]);
  const draw = (x: number, y: number, zoom: number): boolean => {
    screen.reset();
    return tiles.draw(screen.ctx, viewAt(x, y, zoom), zoom);
  };

  beforeEach(() => {
    made = [];
    clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    tiles = new TileCache(
      (_ctx, rect, zoom) => {
        made.push({ rect, zoom });
        clock += 5;
      },
      () =>
        ({
          getContext: () => mockCanvas2D().ctx,
        }) as unknown as HTMLCanvasElement,
    );
  });

  it('draws the picture once and copies it from then on', () => {
    expect(draw(0, 0, 10)).toBe(true);
    const count = made.length;
    expect(count).toBeGreaterThan(0);
    expect(copies()).toHaveLength(count);
    expect(draw(20, 10, 10)).toBe(true);
    expect(made).toHaveLength(count);
  });

  it('covers the view, and never enlarges a tile', () => {
    draw(300, -900, 10);
    expect(new Set(made.map(({ zoom }) => zoom))).toEqual(new Set([8]));
    const view = viewAt(300, -900, 10);
    const boxes = copies().map(([x, y, width, height]) => [
      x,
      y,
      x + width,
      y + height,
    ]);
    expect(Math.min(...boxes.map(([left]) => left))).toBeLessThan(view.minX);
    expect(Math.min(...boxes.map(([, top]) => top))).toBeLessThan(view.minY);
    expect(Math.max(...boxes.map((box) => box[2]))).toBeGreaterThan(view.maxX);
    expect(Math.max(...boxes.map((box) => box[3]))).toBeGreaterThan(view.maxY);
  });

  it('makes a few tiles per frame, and shows older ones meanwhile', () => {
    draw(0, 0, 10);
    const before = made.length;
    // One level further out: other tiles, which take 5 ms each.
    expect(draw(0, 0, 20)).toBe(false);
    expect(made.length - before).toBe(2);
    expect(copies().length).toBeGreaterThan(2);
    let frames = 1;
    while (!draw(0, 0, 20)) frames++;
    expect(frames).toBeLessThan(10);
  });

  it('forgets the picture when it changes', () => {
    draw(0, 0, 10);
    const count = made.length;
    tiles.clear();
    draw(0, 0, 10);
    expect(made).toHaveLength(2 * count);
  });

  it('keeps a limited number of tiles', () => {
    draw(0, 0, 10);
    const first = made.length;
    for (let i = 1; i <= 60; i++) while (!draw(i * 20_000, 0, 10));
    const before = made.length;
    draw(0, 0, 10);
    expect(made.length - before).toBeGreaterThan(0);
    expect(made.length - before).toBeLessThanOrEqual(first);
  });
});
