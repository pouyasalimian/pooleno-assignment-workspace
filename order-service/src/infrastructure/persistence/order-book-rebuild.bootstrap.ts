import { OnApplicationBootstrap } from '@nestjs/common';
import { RebuildOrderBooksService } from '../../application/orders/rebuild-order-books.service.js';

/** Blocks application startup until active persisted orders are restored. */
export class OrderBookRebuildBootstrap implements OnApplicationBootstrap {
  constructor(private readonly rebuild: RebuildOrderBooksService) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.rebuild.execute();
  }
}
