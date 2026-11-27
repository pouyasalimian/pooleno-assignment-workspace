import {
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { PlaceOrderUseCase } from '../../application/orders/place-order.use-case.js';
import type { OrderRepository } from '../../application/ports/order.repository.js';
import { ORDER_REPOSITORY } from '../../application/ports/persistence.tokens.js';
import { MarketSymbol } from '../../domain/order/value-objects/market-symbol.js';
import { Price } from '../../domain/order/value-objects/price.js';
import { Quantity } from '../../domain/order/value-objects/quantity.js';
import { CreateOrderDto } from './create-order.dto.js';
import { PaginationDto } from '../shared/pagination.dto.js';
import { pageResponse } from '../shared/page-response.js';
import { orderResponse } from './order-response.mapper.js';
import { API_ROUTES } from '../../configs/configuration.constants.js';
import {
  CreateOrderResponseDto,
  OrderPageResponseDto,
  OrderResponseDto,
} from '../shared/api-models.dto.js';

@ApiTags('Orders')
@Controller(API_ROUTES.ORDERS)
export class OrdersController {
  constructor(
    private readonly placeOrder: PlaceOrderUseCase,
    @Inject(ORDER_REPOSITORY) private readonly orders: OrderRepository,
  ) {}

  @Post()
  @ApiBody({ type: CreateOrderDto })
  @ApiCreatedResponse({
    description: 'Order and ORDER_ACCEPTED outbox event committed.',
    type: CreateOrderResponseDto,
  })
  async create(@Body() dto: CreateOrderDto) {
    const result = await this.placeOrder.execute({
      id: randomUUID(),
      market: MarketSymbol.parse(dto.market),
      side: dto.side,
      type: dto.type,
      price: Price.parse(dto.price),
      quantity: Quantity.parse(dto.quantity),
    });
    return {
      order: orderResponse(result.order),
      trades: result.trades.map((trade) => ({
        id: trade.id,
        market: trade.market.value,
        buyOrderId: trade.buyOrderId,
        sellOrderId: trade.sellOrderId,
        price: trade.price.toString(),
        quantity: trade.quantity.toString(),
        createdAt: trade.createdAt.toISOString(),
      })),
      eventId: result.eventId,
      accepted: true,
    };
  }

  @Get()
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 20 })
  @ApiOkResponse({
    description: 'Paginated orders.',
    type: OrderPageResponseDto,
  })
  async list(@Query() pagination: PaginationDto) {
    const offset = (pagination.page - 1) * pagination.limit;
    const [items, total] = await Promise.all([
      this.orders.findPage(offset, pagination.limit),
      this.orders.count(),
    ]);
    return pageResponse(
      items.map(orderResponse),
      pagination.page,
      pagination.limit,
      total,
    );
  }

  @Get(':id')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ description: 'Order details.', type: OrderResponseDto })
  async get(@Param('id', new ParseUUIDPipe()) id: string) {
    const order = await this.orders.findById(id);
    if (!order) throw new NotFoundException(`Order ${id} was not found`);
    return orderResponse(order);
  }
}
