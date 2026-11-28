import { Controller, Get, Inject, Param } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { GetDelivery } from '../../../application/use-cases/queries';
import { respond } from '../http-error.mapper';
import { ParseIdPipe } from '../parse-id.pipe';
import { DeliveryResponse, toDeliveryResponse } from '../responses';

@ApiTags('deliveries')
@Controller('deliveries')
export class DeliveriesController {
  constructor(@Inject(GetDelivery) private readonly getDelivery: GetDelivery) {}

  /** No authentication (not part of the brief): the unguessable UUID is the only guard. */
  @Get(':id')
  @ApiOkResponse({ type: DeliveryResponse })
  @ApiNotFoundResponse({ description: 'Unknown or malformed id' })
  async one(@Param('id', new ParseIdPipe()) id: string) {
    return toDeliveryResponse(await respond(this.getDelivery.execute(id)));
  }
}
