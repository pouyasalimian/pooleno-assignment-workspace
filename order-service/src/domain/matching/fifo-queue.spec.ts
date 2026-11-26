import { FifoQueue } from './fifo-queue.js';

describe('FifoQueue', () => {
  it('appends and removes in FIFO order with O(1) head/tail access', () => {
    const queue = new FifoQueue<string>();
    expect(queue.peek()).toBeUndefined();
    expect(queue.dequeue()).toBeUndefined();

    queue.enqueue('first');
    queue.enqueue('second');
    expect(queue.head).toBe('first');
    expect(queue.tail).toBe('second');
    expect(queue.size).toBe(2);
    expect([...queue]).toEqual(['first', 'second']);
    expect(queue.dequeue()).toBe('first');
    expect(queue.dequeue()).toBe('second');
    expect(queue.head).toBeUndefined();
    expect(queue.tail).toBeUndefined();
    expect(queue.size).toBe(0);

    queue.enqueue('after-empty');
    expect(queue.toArray()).toEqual(['after-empty']);
  });
});
