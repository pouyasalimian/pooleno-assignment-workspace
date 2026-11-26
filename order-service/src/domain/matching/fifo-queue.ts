interface QueueNode<T> {
  value: T;
  next?: QueueNode<T>;
}

/** Linked FIFO queue. Enqueue, peek, and dequeue are O(1). */
export class FifoQueue<T> {
  private first?: QueueNode<T>;
  private last?: QueueNode<T>;
  private count = 0;

  get size(): number {
    return this.count;
  }

  get head(): T | undefined {
    return this.first?.value;
  }

  get tail(): T | undefined {
    return this.last?.value;
  }

  enqueue(value: T): void {
    const node: QueueNode<T> = { value };
    if (this.last) {
      this.last.next = node;
    } else {
      this.first = node;
    }
    this.last = node;
    this.count += 1;
  }

  peek(): T | undefined {
    return this.first?.value;
  }

  dequeue(): T | undefined {
    if (!this.first) return undefined;

    const node = this.first;
    this.first = node.next;
    this.count -= 1;
    if (!this.first) this.last = undefined;
    return node.value;
  }

  replaceHead(expected: T, replacement: T): boolean {
    if (!this.first || this.first.value !== expected) return false;
    this.first.value = replacement;
    return true;
  }

  toArray(): T[] {
    const values: T[] = [];
    let node = this.first;
    while (node) {
      values.push(node.value);
      node = node.next;
    }
    return values;
  }

  *[Symbol.iterator](): IterableIterator<T> {
    let node = this.first;
    while (node) {
      yield node.value;
      node = node.next;
    }
  }
}
