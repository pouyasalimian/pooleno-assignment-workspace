import { Controller, Get, Param } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { OrderBookRegistry } from '../../application/orders/order-book-registry.js';
import { OrderSide } from '../../domain/order/enums/order-side.js';
import { MarketSymbol } from '../../domain/order/value-objects/market-symbol.js';
import { formatUnits } from '../../domain/order/value-objects/financial-precision.js';
import { ApiParam } from '@nestjs/swagger';
import { OrderBookResponseDto } from '../shared/api-models.dto.js';
import { API_ROUTES } from '../../configs/configuration.constants.js';

@ApiTags('Order book')
@Controller(API_ROUTES.ORDER_BOOK)
export class OrderBookController {
  constructor(private readonly books: OrderBookRegistry) {}

  @Get(':market')
  @ApiParam({ name: 'market', example: 'BTC-USD' })
  @ApiOkResponse({
    description: 'Current in-memory price levels for a market.',
    type: OrderBookResponseDto,
  })
  get(@Param('market') marketValue: string) {
    const market = MarketSymbol.parse(marketValue);
    const book = this.books.get(market);
    const levels = (side: OrderSide) =>
      [...(book?.levelsInPriorityOrder(side) ?? [])].map((level) => {
        const orders = level.orders.toArray();
        const totalUnits = orders.reduce(
          (total, order) => total + order.remainingQuantity.units,
          0n,
        );
        return {
          price: level.price.toString(),
          quantity: formatUnits(totalUnits),
          orderCount: orders.length,
        };
      });
    return {
      market: market.value,
      bids: levels(OrderSide.BUY),
      asks: levels(OrderSide.SELL),
    };
  }
}
