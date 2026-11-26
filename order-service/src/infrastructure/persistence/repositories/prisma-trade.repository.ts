import type { TradeRepository } from '../../../application/ports/trade.repository.js';
import type { Trade } from '../../../domain/trade/trade.js';
import { TradeMapper } from '../mappers/trade.mapper.js';
import type { PrismaPersistenceClient } from '../prisma-persistence-client.js';

export class PrismaTradeRepository implements TradeRepository {
  constructor(private readonly prisma: PrismaPersistenceClient) {}

  async findByOrderId(orderId: string): Promise<Trade[]> {
    const records = await this.prisma.trade.findMany({
      where: { OR: [{ buyOrderId: orderId }, { sellOrderId: orderId }] },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return records.map((record) => TradeMapper.toDomain(record));
  }

  async findPage(offset: number, limit: number): Promise<Trade[]> {
    const records = await this.prisma.trade.findMany({
      skip: offset,
      take: limit,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return records.map((record) => TradeMapper.toDomain(record));
  }

  count(): Promise<number> {
    return this.prisma.trade.count();
  }

  async saveMany(trades: readonly Trade[]): Promise<void> {
    if (trades.length === 0) return;
    await this.prisma.trade.createMany({
      data: trades.map((trade) => TradeMapper.toCreateInput(trade)),
    });
  }
}
