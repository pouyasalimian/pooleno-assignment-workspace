import { OnApplicationBootstrap } from '@nestjs/common';
import { RebuildOrderBooksService } from '../../application/orders/rebuild-order-books.service.js';
import { OrderBookReadiness } from '../../application/readiness/order-book-readiness.js';

/** Blocks application startup until active persisted orders are restored. */
export class OrderBookRebuildBootstrap implements OnApplicationBootstrap {
  constructor(
    private readonly rebuild: RebuildOrderBooksService,
    private readonly readiness: OrderBookReadiness,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.rebuild.execute();
    this.readiness.markRestored();
  }
}
