import { BinaryHeap } from './binary-heap.js';

describe('BinaryHeap', () => {
  it('preserves min-heap ordering after mixed insertions and arbitrary removals', () => {
    const heap = new BinaryHeap<number>((left, right) => left - right);
    const inserted = [8, 3, 12, 1, 7, 4, 10, 2, 9, 6, 5, 11];
    for (const value of inserted) heap.push(value);

    expect(heap.peek()).toBe(1);
    expect(heap.remove(7)).toBe(true);
    expect(heap.remove(1)).toBe(true);
    expect(heap.remove(100)).toBe(false);

    const expected = inserted
      .filter((value) => value !== 7 && value !== 1)
      .sort((left, right) => left - right);
    expect(Array.from({ length: heap.size }, () => heap.pop())).toEqual(
      expected,
    );
    expect(heap.pop()).toBeUndefined();
  });

  it('supports max-heap ordering through the comparator', () => {
    const heap = new BinaryHeap<number>((left, right) => right - left);
    for (const value of [3, 10, 1, 8, 5]) heap.push(value);

    expect(Array.from({ length: heap.size }, () => heap.pop())).toEqual([
      10, 8, 5, 3, 1,
    ]);
  });
});
