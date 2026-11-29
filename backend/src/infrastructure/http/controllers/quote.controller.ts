import { Controller, Get, Inject, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { QuoteTransaction } from '../../../application/use-cases/quote-transaction';
import { QuoteQueryDto } from '../quote-query.dto';
import { respond } from '../http-error.mapper';
import { QuoteResponse } from '../responses';

@ApiTags('quote')
@Controller('quote')
export class QuoteController {
  constructor(
    @Inject(QuoteTransaction)
    private readonly quoteTransaction: QuoteTransaction,
  ) {}

  @Get()
  @ApiOkResponse({
    type: QuoteResponse,
    description:
      'What the purchase would cost: the same amounts the payment will be created with',
  })
  @ApiBadRequestResponse({ description: 'Invalid product id or quantity' })
  @ApiNotFoundResponse({ description: 'Unknown product' })
  async quote(@Query() query: QuoteQueryDto) {
    return respond(this.quoteTransaction.execute(query));
  }
}
