import { Type } from 'class-transformer';
import { IsInt, IsString, ValidateNested } from 'class-validator';

class CustomerDto {
  @IsString() email!: string;
  @IsString() fullName!: string;
  @IsString() phone!: string;
}

class DeliveryDto {
  @IsString() address!: string;
  @IsString() city!: string;
  @IsString() region!: string;
  @IsString() postalCode!: string;
}

/**
 * Shape only: types and the exact set of allowed fields. The global ValidationPipe uses
 * `whitelist` + `forbidNonWhitelisted`, so anything else (a card number, a CVC...) is a 400.
 * Business rules live in the use case, not here. It is structurally a CreateTransactionCommand.
 */
export class CreateTransactionDto {
  @IsString() idempotencyKey!: string;
  @IsString() productId!: string;
  @IsInt() quantity!: number;
  /** Card token created client-side: the only card data the API accepts. */
  @IsString() cardToken!: string;
  /** Tokens of the two contracts the customer accepted (GET /payment/terms). */
  @IsString() acceptanceToken!: string;
  @IsString() personalDataAuthToken!: string;
  @ValidateNested() @Type(() => CustomerDto) customer!: CustomerDto;
  @ValidateNested() @Type(() => DeliveryDto) delivery!: DeliveryDto;
}
