/** A min-heap according to the supplied comparator. */
export class BinaryHeap<T> {
  private readonly values: T[] = [];

  constructor(private readonly compare: (left: T, right: T) => number) {}

  get size(): number {
    return this.values.length;
  }

  peek(): T | undefined {
    return this.values[0];
  }

  toArray(): readonly T[] {
    return [...this.values];
  }

  /** Yields heap values in priority order without changing the live heap. */
  *inPriorityOrder(): IterableIterator<T> {
    if (this.values.length === 0) return;

    const candidates = new BinaryHeap<number>((left, right) =>
      this.compare(this.values[left]!, this.values[right]!),
    );
    candidates.push(0);

    while (candidates.size > 0) {
      const index = candidates.pop()!;
      yield this.values[index]!;

      const left = index * 2 + 1;
      const right = left + 1;
      if (left < this.values.length) candidates.push(left);
      if (right < this.values.length) candidates.push(right);
    }
  }

  push(value: T): void {
    this.values.push(value);
    this.bubbleUp(this.values.length - 1);
  }

  pop(): T | undefined {
    if (this.values.length === 0) return undefined;
    return this.removeAt(0);
  }

  /** Removes the first matching item. Lookup is O(n); heap repair is O(log n). */
  remove(value: T): boolean {
    const index = this.values.indexOf(value);
    if (index < 0) return false;
    this.removeAt(index);
    return true;
  }

  private removeAt(index: number): T {
    const removed = this.values[index]!;
    const last = this.values.pop()!;
    if (index < this.values.length) {
      this.values[index] = last;
      const parent = Math.floor((index - 1) / 2);
      if (
        index > 0 &&
        this.compare(this.values[index]!, this.values[parent]!) < 0
      ) {
        this.bubbleUp(index);
      } else {
        this.bubbleDown(index);
      }
    }
    return removed;
  }

  private bubbleUp(startIndex: number): void {
    let index = startIndex;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (this.compare(this.values[index]!, this.values[parent]!) >= 0) return;
      this.swap(index, parent);
      index = parent;
    }
  }

  private bubbleDown(startIndex: number): void {
    let index = startIndex;
    while (true) {
      const left = index * 2 + 1;
      const right = left + 1;
      let best = index;

      if (
        left < this.values.length &&
        this.compare(this.values[left]!, this.values[best]!) < 0
      ) {
        best = left;
      }
      if (
        right < this.values.length &&
        this.compare(this.values[right]!, this.values[best]!) < 0
      ) {
        best = right;
      }
      if (best === index) return;

      this.swap(index, best);
      index = best;
    }
  }

  private swap(left: number, right: number): void {
    [this.values[left], this.values[right]] = [
      this.values[right]!,
      this.values[left]!,
    ];
  }
}
