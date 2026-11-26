import { Trade as DomainTrade } from '../../../domain/trade/trade.js';
import { MarketSymbol } from '../../../domain/order/value-objects/market-symbol.js';
import { Price } from '../../../domain/order/value-objects/price.js';
import { Quantity } from '../../../domain/order/value-objects/quantity.js';
import { FINANCIAL_DECIMAL_PLACES } from '../../../domain/order/value-objects/financial-precision.js';
import {
  Prisma,
  Trade as PrismaTrade,
} from '../../../generated/prisma/client.js';

export class TradeMapper {
  static toCreateInput(trade: DomainTrade): Prisma.TradeUncheckedCreateInput {
    return {
      id: trade.id,
      market: trade.market.value,
      buyOrderId: trade.buyOrderId,
      sellOrderId: trade.sellOrderId,
      price: new Prisma.Decimal(trade.price.toString()),
      quantity: new Prisma.Decimal(trade.quantity.toString()),
      createdAt: trade.createdAt,
    };
  }

  static toDomain(record: PrismaTrade): DomainTrade {
    return DomainTrade.create({
      id: record.id,
      market: MarketSymbol.parse(record.market),
      buyOrderId: record.buyOrderId,
      sellOrderId: record.sellOrderId,
      price: Price.parse(record.price.toFixed(FINANCIAL_DECIMAL_PLACES)),
      quantity: Quantity.parse(
        record.quantity.toFixed(FINANCIAL_DECIMAL_PLACES),
      ),
      createdAt: record.createdAt,
    });
  }
}
