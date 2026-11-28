import { Controller, Get, Inject } from '@nestjs/common';
import { ApiBadGatewayResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { GetPaymentTerms } from '../../../application/use-cases/queries';
import { respond } from '../http-error.mapper';
import { PaymentTermsResponse, toPaymentTermsResponse } from '../responses';

@ApiTags('payment')
@Controller('payment')
export class PaymentController {
  constructor(
    @Inject(GetPaymentTerms) private readonly getTerms: GetPaymentTerms,
  ) {}

  @Get('terms')
  @ApiOkResponse({
    type: PaymentTermsResponse,
    description:
      'The two contracts the customer must accept before paying. Tokens expire: fetch them fresh.',
  })
  @ApiBadGatewayResponse({
    description: 'The payment gateway could not provide them',
  })
  async terms() {
    return toPaymentTermsResponse(await respond(this.getTerms.execute()));
  }
}
