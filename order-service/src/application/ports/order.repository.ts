import type { Order } from '../../domain/order/order.js';
import type { MarketSymbol } from '../../domain/order/value-objects/market-symbol.js';

export interface OrderRepository {
  findById(id: string): Promise<Order | null>;
  findActiveByMarket(market: MarketSymbol): Promise<Order[]>;
  findAllActive(): Promise<Order[]>;
  findPage(offset: number, limit: number): Promise<Order[]>;
  count(): Promise<number>;
  create(order: Order): Promise<void>;
  save(order: Order): Promise<void>;
  saveMany(orders: readonly Order[]): Promise<void>;
}
