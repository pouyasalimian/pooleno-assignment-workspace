import type { MarketLock } from '../../application/ports/market-lock.js';

/** Process-local serialization only; it does not coordinate multiple processes. */
export class InMemoryMarketLock implements MarketLock {
  private readonly tails = new Map<string, Promise<void>>();

  async runExclusive<Result>(
    market: string,
    operation: () => Promise<Result>,
  ): Promise<Result> {
    const previous = this.tails.get(market);
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.tails.set(market, current);

    if (previous) await previous;
    try {
      return await operation();
    } finally {
      release();
      if (this.tails.get(market) === current) this.tails.delete(market);
    }
  }
}
