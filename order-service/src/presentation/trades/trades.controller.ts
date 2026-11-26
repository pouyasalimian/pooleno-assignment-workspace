import { Controller, Get, Inject, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { TRADE_REPOSITORY } from '../../application/ports/persistence.tokens.js';
import type { TradeRepository } from '../../application/ports/trade.repository.js';
import { PaginationDto } from '../shared/pagination.dto.js';
import { pageResponse } from '../shared/page-response.js';
import { tradeResponse } from '../orders/order-response.mapper.js';

@ApiTags('Trades')
@Controller('trades')
export class TradesController {
  constructor(
    @Inject(TRADE_REPOSITORY) private readonly trades: TradeRepository,
  ) {}

  @Get()
  @ApiOkResponse({ description: 'Paginated trades.' })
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
