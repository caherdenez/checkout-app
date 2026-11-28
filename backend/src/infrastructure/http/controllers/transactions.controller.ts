import { Body, Controller, Get, Inject, Param, Post } from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CreateTransaction } from '../../../application/use-cases/create-transaction';
import { SyncTransactionStatus } from '../../../application/use-cases/sync-transaction-status';
import { CreateTransactionDto } from '../create-transaction.dto';
import { respond } from '../http-error.mapper';
import { ParseIdPipe } from '../parse-id.pipe';
import { TransactionResponse, toTransactionResponse } from '../responses';

@ApiTags('transactions')
@Controller('transactions')
export class TransactionsController {
  constructor(
    @Inject(CreateTransaction) private readonly create: CreateTransaction,
    @Inject(SyncTransactionStatus) private readonly sync: SyncTransactionStatus,
  ) {}

  @Post()
  @ApiCreatedResponse({
    type: TransactionResponse,
    description:
      'Creates the payment and returns it (usually PENDING: poll GET /transactions/:id). A DECLINED payment is a normal 201 with status DECLINED. Retrying with the same idempotencyKey returns the same transaction.',
  })
  @ApiBadRequestResponse({
    description: 'Invalid body, or unexpected fields such as card data',
  })
  @ApiNotFoundResponse({ description: 'Unknown product' })
  @ApiConflictResponse({ description: 'Out of stock' })
  @ApiBadGatewayResponse({
    description: 'The gateway rejected the payment request',
  })
  async createTransaction(@Body() body: CreateTransactionDto) {
    return toTransactionResponse(await respond(this.create.execute(body)));
  }

  @Get(':id')
  @ApiOkResponse({
    type: TransactionResponse,
    description:
      'Current status. While PENDING it asks the gateway and updates the transaction.',
  })
  @ApiNotFoundResponse({ description: 'Unknown or malformed id' })
  async status(@Param('id', new ParseIdPipe()) id: string) {
    return toTransactionResponse(await respond(this.sync.execute(id)));
  }
}
