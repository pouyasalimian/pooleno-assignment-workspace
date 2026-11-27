import { Controller, Get, Inject, Query } from '@nestjs/common';
import { ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import { TRADE_REPOSITORY } from '../../application/ports/persistence.tokens.js';
import type { TradeRepository } from '../../application/ports/trade.repository.js';
import { PaginationDto } from '../shared/pagination.dto.js';
import { pageResponse } from '../shared/page-response.js';
import { tradeResponse } from '../orders/order-response.mapper.js';
import { TradePageResponseDto } from '../shared/api-models.dto.js';
import { API_ROUTES } from '../../configs/configuration.constants.js';

@ApiTags('Trades')
@Controller(API_ROUTES.TRADES)
export class TradesController {
  constructor(
    @Inject(TRADE_REPOSITORY) private readonly trades: TradeRepository,
  ) {}

  @Get()
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 20 })
  @ApiOkResponse({
    description: 'Paginated trades.',
    type: TradePageResponseDto,
  })
  async list(@Query() pagination: PaginationDto) {
    const offset = (pagination.page - 1) * pagination.limit;
    const [items, total] = await Promise.all([
      this.trades.findPage(offset, pagination.limit),
      this.trades.count(),
    ]);
    return pageResponse(
      items.map(tradeResponse),
      pagination.page,
      pagination.limit,
      total,
    );
  }
}
