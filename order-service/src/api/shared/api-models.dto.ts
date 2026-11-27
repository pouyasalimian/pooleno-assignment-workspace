import { ApiProperty } from '@nestjs/swagger';
import { OrderSide } from '../../domain/order/enums/order-side.js';
import { OrderStatus } from '../../domain/order/enums/order-status.js';
import { OrderType } from '../../domain/order/enums/order-type.js';

export class OrderResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'BTC-USD' })
  market!: string;

  @ApiProperty({ enum: OrderSide })
  side!: OrderSide;

  @ApiProperty({ enum: OrderType })
  type!: OrderType;

  @ApiProperty({ type: String, example: '65000.25' })
  price!: string;

  @ApiProperty({ type: String, example: '0.01' })
  quantity!: string;

  @ApiProperty({ type: String, example: '0.01' })
  remainingQuantity!: string;

  @ApiProperty({ enum: OrderStatus })
  status!: OrderStatus;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class TradeResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'BTC-USD' })
  market!: string;

  @ApiProperty({ format: 'uuid' })
  buyOrderId!: string;

  @ApiProperty({ format: 'uuid' })
  sellOrderId!: string;

  @ApiProperty({ type: String, example: '65000.25' })
  price!: string;

  @ApiProperty({ type: String, example: '0.01' })
  quantity!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class CreateOrderResponseDto {
  @ApiProperty({ type: OrderResponseDto })
  order!: OrderResponseDto;

  @ApiProperty({ type: [TradeResponseDto] })
  trades!: TradeResponseDto[];

  @ApiProperty({ format: 'uuid' })
  eventId!: string;

  @ApiProperty({ example: true })
  accepted!: boolean;
}

export class OrderPageResponseDto {
  @ApiProperty({ type: [OrderResponseDto] })
  items!: OrderResponseDto[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 42 })
  total!: number;

  @ApiProperty({ example: 3 })
  totalPages!: number;
}

export class TradePageResponseDto {
  @ApiProperty({ type: [TradeResponseDto] })
  items!: TradeResponseDto[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 42 })
  total!: number;

  @ApiProperty({ example: 3 })
  totalPages!: number;
}

export class OrderBookLevelResponseDto {
  @ApiProperty({ type: String, example: '65000.25' })
  price!: string;

  @ApiProperty({ type: String, example: '1.25' })
  quantity!: string;

  @ApiProperty({ example: 4 })
  orderCount!: number;
}

export class OrderBookResponseDto {
  @ApiProperty({ example: 'BTC-USD' })
  market!: string;

  @ApiProperty({ type: [OrderBookLevelResponseDto] })
  bids!: OrderBookLevelResponseDto[];

  @ApiProperty({ type: [OrderBookLevelResponseDto] })
  asks!: OrderBookLevelResponseDto[];
}
