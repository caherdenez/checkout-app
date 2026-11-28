import { Controller, Get, Inject, Param } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { GetCustomer } from '../../../application/use-cases/queries';
import { respond } from '../http-error.mapper';
import { ParseIdPipe } from '../parse-id.pipe';
import { CustomerResponse, toCustomerResponse } from '../responses';

@ApiTags('customers')
@Controller('customers')
export class CustomersController {
  constructor(@Inject(GetCustomer) private readonly getCustomer: GetCustomer) {}

  /** No authentication (not part of the brief): the unguessable UUID is the only guard. */
  @Get(':id')
  @ApiOkResponse({ type: CustomerResponse })
  @ApiNotFoundResponse({ description: 'Unknown or malformed id' })
  async one(@Param('id', new ParseIdPipe()) id: string) {
    return toCustomerResponse(await respond(this.getCustomer.execute(id)));
  }
}
