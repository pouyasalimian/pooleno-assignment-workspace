import { IsEnum, IsString, Matches } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { OrderSide } from '../../domain/order/enums/order-side.js';
import { OrderType } from '../../domain/order/enums/order-type.js';

export class CreateOrderDto {
  @ApiProperty({
    example: 'BTC-USD',
    pattern: '^[A-Z0-9]{2,12}-[A-Z0-9]{2,12}$',
  })
  @Matches(/^[A-Z0-9]{2,12}-[A-Z0-9]{2,12}$/)
  @IsString()
  market!: string;

  @ApiProperty({ enum: OrderSide, example: OrderSide.BUY })
  @IsEnum(OrderSide)
  side!: OrderSide;

  @ApiProperty({ enum: OrderType, example: OrderType.LIMIT })
  @IsEnum(OrderType)
  type!: OrderType;

  @ApiProperty({
    type: String,
    example: '65000.25',
    pattern: '^\\d+(?:\\.\\d{1,8})?$',
  })
  @Matches(/^\d+(?:\.\d{1,8})?$/)
  price!: string;

  @ApiProperty({
    type: String,
    example: '0.01',
    pattern: '^\\d+(?:\\.\\d{1,8})?$',
  })
  @Matches(/^\d+(?:\.\d{1,8})?$/)
  quantity!: string;
}
