import { describe, expect, it } from 'vitest';
import { InMemoryMarketLock } from './in-memory-market-lock.js';

describe('InMemoryMarketLock', () => {
  it('serializes operations for one market and allows other markets through', async () => {
    const lock = new InMemoryMarketLock();
    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const order: string[] = [];
    const first = lock.runExclusive('BTC-USD', async () => {
      order.push('first-start');
      await gate;
      order.push('first-end');
    });
    const second = lock.runExclusive('BTC-USD', async () => {
      order.push('second');
    });
    const otherMarket = lock.runExclusive('ETH-USD', async () => {
      order.push('other-market');
    });

    await otherMarket;
    expect(order).toEqual(['first-start', 'other-market']);
    releaseFirst();
    await Promise.all([first, second]);
    expect(order).toEqual([
      'first-start',
      'other-market',
      'first-end',
      'second',
    ]);
  });

  it('releases the queue after a failed operation', async () => {
    const lock = new InMemoryMarketLock();
    await expect(
      lock.runExclusive('BTC-USD', async () => {
        throw new Error('failed');
      }),
    ).rejects.toThrow('failed');
    await expect(
      lock.runExclusive('BTC-USD', async () => 'recovered'),
    ).resolves.toBe('recovered');
  });
});
