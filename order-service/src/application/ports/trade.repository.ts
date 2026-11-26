import type { Trade } from '../../domain/trade/trade.js';

export interface TradeRepository {
  findByOrderId(orderId: string): Promise<Trade[]>;
  saveMany(trades: readonly Trade[]): Promise<void>;
}
