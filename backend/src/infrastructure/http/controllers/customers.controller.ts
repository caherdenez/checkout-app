import { Controller, Get, Inject, Param, UseGuards } from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiSecurity,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { GetCustomer } from '../../../application/use-cases/queries';
import { AccessKeyGuard, GrantedTransactionId } from '../access-key.guard';
import { respond } from '../http-error.mapper';
import { ParseIdPipe } from '../parse-id.pipe';
import { CustomerResponse, toCustomerResponse } from '../responses';

@ApiTags('customers')
@ApiSecurity('checkout-key')
@UseGuards(AccessKeyGuard)
@Controller('customers')
export class CustomersController {
  constructor(@Inject(GetCustomer) private readonly getCustomer: GetCustomer) {}

  /** Personal data: only for the holder of the access key of a purchase made by this customer. */
  @Get(':id')
  @ApiOkResponse({ type: CustomerResponse })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid access key' })
  @ApiNotFoundResponse({
    description:
      'Unknown id, malformed id, or not the customer of this purchase',
  })
  async one(
    @Param('id', new ParseIdPipe()) id: string,
    @GrantedTransactionId() granted: string,
  ) {
    return toCustomerResponse(
      await respond(this.getCustomer.execute(id, granted)),
    );
  }
}
