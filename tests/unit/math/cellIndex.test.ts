import { describe, expect, it } from 'vitest';
import { CellIndex } from '../../../ts/math/cellIndex.js';

describe('CellIndex', () => {
  it('finds an id in every cell its box overlaps', () => {
    const index = new CellIndex(100);
    index.insertBounds(50, 50, 250, 50, 7); // cells x 0..2, y 0

    expect(index.queryRect(0, 0, 10, 10)).toEqual([7]);
    expect(index.queryRect(210, 0, 220, 99)).toEqual([7]);
    expect(index.queryRect(300, 0, 310, 10)).toEqual([]);
    expect(index.queryRect(0, 100, 250, 150)).toEqual([]);
    expect(index.cellCount).toBe(3);
  });

  it('returns each id once, in cell-visit then insertion order', () => {
    const index = new CellIndex(100);
    index.insertBounds(0, 0, 350, 0, 2); // x cells 0..3
    index.insertBounds(120, 0, 130, 0, 1); // x cell 1
    index.insertBounds(10, 0, 20, 0, 0); // x cell 0

    // Cell 0 holds [2, 0], cell 1 holds [2, 1]: 2 first, then 0, then 1.
    expect(index.queryRect(0, 0, 399, 0)).toEqual([2, 0, 1]);
    // A second query starts clean: the dedup stamp is per query.
    expect(index.queryRect(0, 0, 399, 0)).toEqual([2, 0, 1]);
  });

  it('query is the square of half-width radius around a point', () => {
    const index = new CellIndex(10);
    index.insertPoint(25, 25, 0);
    index.insertPoint(95, 95, 1);

    expect(index.query(20, 20, 6)).toEqual([0]);
    expect(index.query(20, 20, 80)).toEqual([0, 1]);
    expect(index.query(60, 60, 5)).toEqual([]);
  });

  it('handles negative coordinates', () => {
    const index = new CellIndex(100);
    index.insertBounds(-250, -50, -150, -10, 3);

    expect(index.cellOf(-1)).toBe(-1);
    expect(index.queryRect(-160, -60, -155, -55)).toEqual([3]);
    expect(index.queryRect(0, 0, 50, 50)).toEqual([]);
  });

  it('appends to the array it is given', () => {
    const index = new CellIndex(100);
    index.insertPoint(5, 5, 4);
    const out = [9];

    expect(index.queryRect(0, 0, 10, 10, out)).toBe(out);
    expect(out).toEqual([9, 4]);
  });

  it('does not list one owner twice for consecutive inserts into a cell', () => {
    const index = new CellIndex(100);
    index.insertBounds(1, 1, 2, 2, 5);
    index.insertBounds(3, 3, 4, 4, 5);
    index.insertBounds(5, 5, 6, 6, 6);

    expect(index.queryRect(0, 0, 10, 10)).toEqual([5, 6]);
  });

  it('keeps answering correctly as ids are added one at a time', () => {
    const index = new CellIndex(50);
    for (let id = 0; id < 200; id++) {
      index.insertPoint(id * 10, 0, id);
      // Every id so far lies on the x axis: all of them are found, once.
      expect(index.queryRect(0, 0, id * 10, 0)).toHaveLength(id + 1);
    }
  });

  it('clear removes everything and the index can be refilled', () => {
    const index = new CellIndex(100);
    index.insertPoint(5, 5, 0);
    index.clear();

    expect(index.queryRect(0, 0, 10, 10)).toEqual([]);
    expect(index.cellCount).toBe(0);
    index.insertPoint(5, 5, 0);
    expect(index.queryRect(0, 0, 10, 10)).toEqual([0]);
  });

  it('an inverted or infinite box inserts nothing', () => {
    const index = new CellIndex(100);
    index.insertBounds(Infinity, Infinity, -Infinity, -Infinity, 0);

    expect(index.cellCount).toBe(0);
    expect(index.queryRect(-1000, -1000, 1000, 1000)).toEqual([]);
  });

  it('a cell size of 0 or less becomes 1', () => {
    expect(new CellIndex(0).cellSize).toBe(1);
    expect(new CellIndex(-5).cellSize).toBe(1);
  });

  it('cellsSpanned is the number of cells a box covers', () => {
    const index = new CellIndex(100);
    expect(index.cellsSpanned(0, 0, 99, 99)).toBe(1);
    expect(index.cellsSpanned(0, 0, 100, 250)).toBe(6);
    expect(index.cellsSpanned(-1, -1, 1, 1)).toBe(4);
  });
});
