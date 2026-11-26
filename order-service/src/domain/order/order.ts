import { OrderInvariantError } from '../errors/domain-error.js';
import { MarketSymbol } from './value-objects/market-symbol.js';
import { Price } from './value-objects/price.js';
import { Quantity } from './value-objects/quantity.js';
import { OrderSide } from './enums/order-side.js';
import { OrderStatus } from './enums/order-status.js';
import { OrderType } from './enums/order-type.js';

export interface CreateOrderInput {
  id: string;
  market: MarketSymbol;
  side: OrderSide;
  type: OrderType;
  price: Price;
  quantity: Quantity;
  createdAt?: Date;
}

export interface RestoreOrderInput extends CreateOrderInput {
  remainingQuantity: Quantity;
  status: OrderStatus;
  updatedAt: Date;
}

export class Order {
  private constructor(
    readonly id: string,
    readonly market: MarketSymbol,
    readonly side: OrderSide,
    readonly type: OrderType,
    readonly price: Price,
    readonly quantity: Quantity,
    readonly remainingQuantity: Quantity,
    readonly status: OrderStatus,
    readonly createdAt: Date,
    readonly updatedAt: Date,
  ) {
    if (!id.trim()) throw new OrderInvariantError('Order id must not be empty');
    if (remainingQuantity.compareTo(quantity) > 0) {
      throw new OrderInvariantError(
        'Remaining quantity cannot exceed original quantity',
      );
    }
    if (
      status === OrderStatus.OPEN &&
      remainingQuantity.compareTo(quantity) !== 0
    ) {
      throw new OrderInvariantError(
        'Open orders must have their full quantity remaining',
      );
    }
    if (
      status === OrderStatus.PARTIALLY_FILLED &&
      (remainingQuantity.isZero || remainingQuantity.compareTo(quantity) === 0)
    ) {
      throw new OrderInvariantError(
        'Partially filled orders must have some, but not all, quantity remaining',
      );
    }
    if (status === OrderStatus.FILLED && !remainingQuantity.isZero) {
      throw new OrderInvariantError(
        'Filled orders must have zero quantity remaining',
      );
    }
  }

  static create(input: CreateOrderInput): Order {
    const now = input.createdAt ?? new Date();
    return new Order(
      input.id,
      input.market,
      input.side,
      input.type,
      input.price,
      input.quantity,
      input.quantity,
      OrderStatus.OPEN,
      now,
      now,
    );
  }

  static restore(input: RestoreOrderInput): Order {
    return new Order(
      input.id,
      input.market,
      input.side,
      input.type,
      input.price,
      input.quantity,
      input.remainingQuantity,
      input.status,
      input.createdAt ?? new Date(),
      input.updatedAt,
    );
  }

  withExecution(executedQuantity: Quantity, updatedAt = new Date()): Order {
    if (executedQuantity.isZero) {
      throw new OrderInvariantError(
        'Execution quantity must be greater than zero',
      );
    }
    if (executedQuantity.compareTo(this.remainingQuantity) > 0) {
      throw new OrderInvariantError(
        'Execution quantity cannot exceed remaining quantity',
      );
    }

    const remainingQuantity = this.remainingQuantity.subtract(executedQuantity);
    const status = remainingQuantity.isZero
      ? OrderStatus.FILLED
      : OrderStatus.PARTIALLY_FILLED;

    return new Order(
      this.id,
      this.market,
      this.side,
      this.type,
      this.price,
      this.quantity,
      remainingQuantity,
      status,
      this.createdAt,
      updatedAt,
    );
  }
}
