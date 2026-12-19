import { describe, it, expect } from 'vitest';
import { MinHeap } from '../../../ts/math/minHeap.js';

const byValue = (a: number, b: number): number => a - b;

/** Deterministic LCG so the shuffled inputs are the same on every run. */
function makeRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function drain<T>(heap: MinHeap<T>): T[] {
  const out: T[] = [];
  while (heap.size > 0) out.push(heap.pop()!);
  return out;
}

describe('MinHeap', () => {
  it('is empty when created', () => {
    const heap = new MinHeap<number>(byValue);
    expect(heap.size).toBe(0);
    expect(heap.peek()).toBeUndefined();
    expect(heap.pop()).toBeUndefined();
  });

  it('pops a single item and becomes empty again', () => {
    const heap = new MinHeap<number>(byValue);
    heap.push(7);
    expect(heap.size).toBe(1);
    expect(heap.peek()).toBe(7);
    expect(heap.pop()).toBe(7);
    expect(heap.size).toBe(0);
    expect(heap.pop()).toBeUndefined();
  });

  it('peek returns the smallest item without removing it', () => {
    const heap = new MinHeap<number>(byValue);
    for (const value of [5, 3, 8, 1, 4]) heap.push(value);
    expect(heap.peek()).toBe(1);
    expect(heap.size).toBe(5);
  });

  it('pops in ascending order, duplicates included', () => {
    const heap = new MinHeap<number>(byValue);
    for (const value of [5, 3, 8, 3, 1, 9, 1, 0, 5]) heap.push(value);
    expect(drain(heap)).toEqual([0, 1, 1, 3, 3, 5, 5, 8, 9]);
  });

  it('matches a sort on shuffled input of many sizes', () => {
    const random = makeRandom(42);
    for (let size = 0; size <= 64; size++) {
      const values = Array.from({ length: size }, () =>
        Math.floor(random() * 50),
      );
      const heap = new MinHeap<number>(byValue);
      for (const value of values) heap.push(value);
      expect(drain(heap)).toEqual([...values].sort(byValue));
    }
  });

  it('stays ordered when pushes and pops are interleaved', () => {
    const random = makeRandom(7);
    const heap = new MinHeap<number>(byValue);
    const mirror: number[] = [];
    for (let step = 0; step < 500; step++) {
      if (mirror.length > 0 && random() < 0.4) {
        mirror.sort(byValue);
        expect(heap.pop()).toBe(mirror.shift());
      } else {
        const value = Math.floor(random() * 1000);
        heap.push(value);
        mirror.push(value);
      }
      expect(heap.size).toBe(mirror.length);
    }
    expect(drain(heap)).toEqual(mirror.sort(byValue));
  });

  it('orders by the comparator, so a second key breaks ties', () => {
    const heap = new MinHeap<{ distance: number; node: number }>(
      (a, b) => a.distance - b.distance || a.node - b.node,
    );
    heap.push({ distance: 10, node: 3 });
    heap.push({ distance: 5, node: 9 });
    heap.push({ distance: 10, node: 1 });
    heap.push({ distance: 5, node: 2 });
    expect(drain(heap).map((entry) => entry.node)).toEqual([2, 9, 1, 3]);
  });

  it('supports a reversed comparator (max-heap)', () => {
    const heap = new MinHeap<number>((a, b) => b - a);
    for (const value of [2, 9, 4]) heap.push(value);
    expect(drain(heap)).toEqual([9, 4, 2]);
  });
});
