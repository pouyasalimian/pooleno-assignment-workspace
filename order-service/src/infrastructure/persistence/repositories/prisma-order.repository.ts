import type { OrderRepository } from '../../../application/ports/order.repository.js';
import type { Order } from '../../../domain/order/order.js';
import type { MarketSymbol } from '../../../domain/order/value-objects/market-symbol.js';
import { OrderStatus } from '../../../generated/prisma/client.js';
import { OrderMapper } from '../mappers/order.mapper.js';
import type { PrismaPersistenceClient } from '../prisma-persistence-client.js';

export class PrismaOrderRepository implements OrderRepository {
  constructor(private readonly prisma: PrismaPersistenceClient) {}

  async findById(id: string): Promise<Order | null> {
    const record = await this.prisma.order.findUnique({ where: { id } });
    return record ? OrderMapper.toDomain(record) : null;
  }

  async findActiveByMarket(market: MarketSymbol): Promise<Order[]> {
    const records = await this.prisma.order.findMany({
      where: {
        market: market.value,
        status: { in: [OrderStatus.OPEN, OrderStatus.PARTIALLY_FILLED] },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return records.map((record) => OrderMapper.toDomain(record));
  }

  async findAllActive(): Promise<Order[]> {
    const records = await this.prisma.order.findMany({
      where: {
        status: { in: [OrderStatus.OPEN, OrderStatus.PARTIALLY_FILLED] },
      },
      orderBy: [{ market: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    return records.map((record) => OrderMapper.toDomain(record));
  }

  async findPage(offset: number, limit: number): Promise<Order[]> {
    const records = await this.prisma.order.findMany({
      skip: offset,
      take: limit,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return records.map((record) => OrderMapper.toDomain(record));
  }

  count(): Promise<number> {
    return this.prisma.order.count();
  }

  async create(order: Order): Promise<void> {
    await this.prisma.order.create({ data: OrderMapper.toCreateInput(order) });
  }

  async save(order: Order): Promise<void> {
    await this.prisma.order.upsert({
      where: { id: order.id },
      create: OrderMapper.toCreateInput(order),
      update: OrderMapper.toUpdateInput(order),
    });
  }

  async saveMany(orders: readonly Order[]): Promise<void> {
    for (const order of orders) await this.save(order);
  }
}
