export interface MarketLock {
  runExclusive<Result>(
    market: string,
    operation: () => Promise<Result>,
  ): Promise<Result>;
}
