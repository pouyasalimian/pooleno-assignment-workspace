import { Module } from '@nestjs/common';
import { PersistenceModule } from '../infrastructure/persistence/persistence.module.js';
import { OrderBookController } from './orders/order-book.controller.js';
import { OrdersController } from './orders/orders.controller.js';
import { TradesController } from './trades/trades.controller.js';

@Module({
  imports: [PersistenceModule],
  controllers: [OrdersController, OrderBookController, TradesController],
})
export class PresentationModule {}
