import { IsEnum, IsString, Matches } from 'class-validator';
import { OrderSide } from '../../domain/order/enums/order-side.js';
import { OrderType } from '../../domain/order/enums/order-type.js';

export class CreateOrderDto {
  @Matches(/^[A-Z0-9]{2,12}-[A-Z0-9]{2,12}$/)
  @IsString()
  market!: string;

  @IsEnum(OrderSide)
  side!: OrderSide;

  @IsEnum(OrderType)
  type!: OrderType;

  @Matches(/^\d+(?:\.\d{1,8})?$/)
  price!: string;

  @Matches(/^\d+(?:\.\d{1,8})?$/)
  quantity!: string;
}
