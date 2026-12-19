/**
 * Binary min-heap ordered by a caller-supplied comparator (negative when `a`
 * sorts before `b`, like `Array.prototype.sort`). `push` and `pop` are
 * O(log n); `peek` is O(1).
 *
 * The comparator must not depend on state that changes while an item is in the
 * heap — give each entry its own priority and push a fresh entry instead of
 * editing a queued one (the "lazy deletion" pattern `Graph.getShortestPath`
 * uses).
 */
export class MinHeap<T> {
  #items: T[] = [];
  #compare: (a: T, b: T) => number;

  constructor(compare: (a: T, b: T) => number) {
    this.#compare = compare;
  }

  get size(): number {
    return this.#items.length;
  }

  /** The smallest item, without removing it. */
  peek(): T | undefined {
    return this.#items[0];
  }

  push(item: T): void {
    const items = this.#items;
    let index = items.length;
    items.push(item);
    // Sift up: move the hole towards the root while the parent is larger.
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (this.#compare(item, items[parent]) >= 0) break;
      items[index] = items[parent];
      index = parent;
    }
    items[index] = item;
  }

  /** Removes and returns the smallest item (`undefined` when empty). */
  pop(): T | undefined {
    const items = this.#items;
    if (items.length === 0) return undefined;
    const top = items[0];
    const last = items.pop()!;
    const count = items.length;
    if (count === 0) return top;
    // Sift down: re-seat the former last item from the root.
    let index = 0;
    for (;;) {
      const left = 2 * index + 1;
      if (left >= count) break;
      const right = left + 1;
      const child =
        right < count && this.#compare(items[right], items[left]) < 0
          ? right
          : left;
      if (this.#compare(items[child], last) >= 0) break;
      items[index] = items[child];
      index = child;
    }
    items[index] = last;
    return top;
  }
}
