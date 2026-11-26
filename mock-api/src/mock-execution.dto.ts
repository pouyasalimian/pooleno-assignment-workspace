import { IsIn, IsString, Matches } from 'class-validator';

export class MockExecutionDto {
  @IsString()
  @Matches(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
  )
  orderId!: string;

  @IsString()
  @Matches(/^[A-Z0-9]{2,12}-[A-Z0-9]{2,12}$/)
  market!: string;

  @IsIn(['BUY', 'SELL'])
  side!: 'BUY' | 'SELL';

  @IsIn(['LIMIT'])
  type!: 'LIMIT';

  @IsString()
  @Matches(/^(?=.*[1-9])\d+(?:\.\d{1,8})?$/)
  price!: string;

  @IsString()
  @Matches(/^(?=.*[1-9])\d+(?:\.\d{1,8})?$/)
  quantity!: string;
}
