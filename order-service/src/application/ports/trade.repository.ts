import type { Trade } from '../../domain/trade/trade.js';

export interface TradeRepository {
  findByOrderId(orderId: string): Promise<Trade[]>;
  findPage(offset: number, limit: number): Promise<Trade[]>;
  count(): Promise<number>;
  saveMany(trades: readonly Trade[]): Promise<void>;
}
