import { Controller, Get, Inject, Param, UseGuards } from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiSecurity,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { GetDelivery } from '../../../application/use-cases/queries';
import { AccessKeyGuard, GrantedTransactionId } from '../access-key.guard';
import { respond } from '../http-error.mapper';
import { ParseIdPipe } from '../parse-id.pipe';
import { DeliveryResponse, toDeliveryResponse } from '../responses';

@ApiTags('deliveries')
@ApiSecurity('checkout-key')
@UseGuards(AccessKeyGuard)
@Controller('deliveries')
export class DeliveriesController {
  constructor(@Inject(GetDelivery) private readonly getDelivery: GetDelivery) {}

  /** A delivery has the same id as its transaction. Only for the holder of that purchase's access key. */
  @Get(':id')
  @ApiOkResponse({ type: DeliveryResponse })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid access key' })
  @ApiNotFoundResponse({
    description:
      'Unknown id, malformed id, or not the delivery of this purchase',
  })
  async one(
    @Param('id', new ParseIdPipe()) id: string,
    @GrantedTransactionId() granted: string,
  ) {
    return toDeliveryResponse(
      await respond(this.getDelivery.execute(id, granted)),
    );
  }
}
