import { Order as DomainOrder } from '../../../domain/order/order.js';
import { OrderSide as DomainOrderSide } from '../../../domain/order/enums/order-side.js';
import { OrderStatus as DomainOrderStatus } from '../../../domain/order/enums/order-status.js';
import { OrderType as DomainOrderType } from '../../../domain/order/enums/order-type.js';
import { MarketSymbol } from '../../../domain/order/value-objects/market-symbol.js';
import { Price } from '../../../domain/order/value-objects/price.js';
import { Quantity } from '../../../domain/order/value-objects/quantity.js';
import { FINANCIAL_DECIMAL_PLACES } from '../../../domain/order/value-objects/financial-precision.js';
import {
  Order as PrismaOrder,
  Prisma,
} from '../../../generated/prisma/client.js';

export class OrderMapper {
  static toCreateInput(order: DomainOrder): Prisma.OrderUncheckedCreateInput {
    return {
      id: order.id,
      market: order.market.value,
      side: order.side,
      type: order.type,
      price: new Prisma.Decimal(order.price.toString()),
      quantity: new Prisma.Decimal(order.quantity.toString()),
      remainingQuantity: new Prisma.Decimal(order.remainingQuantity.toString()),
      status: order.status,
      sequence: null,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    };
  }

  static toUpdateInput(order: DomainOrder): Prisma.OrderUncheckedUpdateInput {
    return {
      market: order.market.value,
      side: order.side,
      type: order.type,
      price: new Prisma.Decimal(order.price.toString()),
      quantity: new Prisma.Decimal(order.quantity.toString()),
      remainingQuantity: new Prisma.Decimal(order.remainingQuantity.toString()),
      status: order.status,
      updatedAt: order.updatedAt,
    };
  }

  static toDomain(record: PrismaOrder): DomainOrder {
    return DomainOrder.restore({
      id: record.id,
      market: MarketSymbol.parse(record.market),
      side: this.toDomainSide(record.side),
      type: this.toDomainType(record.type),
      price: Price.parse(record.price.toFixed(FINANCIAL_DECIMAL_PLACES)),
      quantity: Quantity.parse(
        record.quantity.toFixed(FINANCIAL_DECIMAL_PLACES),
      ),
      remainingQuantity: this.toRemainingQuantity(record),
      status: this.toDomainStatus(record.status),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });
  }

  private static toRemainingQuantity(record: PrismaOrder): Quantity {
    if (record.remainingQuantity.isZero()) return Quantity.zero();
    return Quantity.parse(
      record.remainingQuantity.toFixed(FINANCIAL_DECIMAL_PLACES),
    );
  }

  private static toDomainSide(side: PrismaOrder['side']): DomainOrderSide {
    switch (side) {
      case 'BUY':
        return DomainOrderSide.BUY;
      case 'SELL':
        return DomainOrderSide.SELL;
    }
  }

  private static toDomainType(type: PrismaOrder['type']): DomainOrderType {
    switch (type) {
      case 'LIMIT':
        return DomainOrderType.LIMIT;
    }
  }

  private static toDomainStatus(
    status: PrismaOrder['status'],
  ): DomainOrderStatus {
    switch (status) {
      case 'OPEN':
        return DomainOrderStatus.OPEN;
      case 'PARTIALLY_FILLED':
        return DomainOrderStatus.PARTIALLY_FILLED;
      case 'FILLED':
        return DomainOrderStatus.FILLED;
    }
  }
}
