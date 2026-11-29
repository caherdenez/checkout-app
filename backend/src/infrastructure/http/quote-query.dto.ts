import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsString } from 'class-validator';

/** Shape only (query strings arrive as text, so the quantity is converted); the rules live in the use case. */
export class QuoteQueryDto {
  @ApiProperty({ format: 'uuid' })
  @IsString()
  productId!: string;
  @ApiProperty({ minimum: 1, maximum: 10 })
  @Type(() => Number)
  @IsInt()
  quantity!: number;
}
