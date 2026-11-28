import {
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiSecurity,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CreateTransaction } from '../../../application/use-cases/create-transaction';
import { SyncTransactionStatus } from '../../../application/use-cases/sync-transaction-status';
import { AccessKeyGuard, GrantedTransactionId } from '../access-key.guard';
import { AccessKeys } from '../access-keys';
import { CreateTransactionDto } from '../create-transaction.dto';
import { respond } from '../http-error.mapper';
import { ParseIdPipe } from '../parse-id.pipe';
import {
  CreatedTransactionResponse,
  TransactionResponse,
  toCreatedTransactionResponse,
  toTransactionResponse,
} from '../responses';

@ApiTags('transactions')
@Controller('transactions')
export class TransactionsController {
  constructor(
    @Inject(CreateTransaction) private readonly create: CreateTransaction,
    @Inject(SyncTransactionStatus) private readonly sync: SyncTransactionStatus,
    @Inject(AccessKeys) private readonly accessKeys: AccessKeys,
  ) {}

  @Post()
  @ApiCreatedResponse({
    type: CreatedTransactionResponse,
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
    const tx = await respond(this.create.execute(body));
    return toCreatedTransactionResponse(tx, this.accessKeys.issue(tx.id));
  }

  @Get(':id')
  @UseGuards(AccessKeyGuard)
  @ApiSecurity('checkout-key')
  @ApiUnauthorizedResponse({ description: 'Missing or invalid access key' })
  @ApiOkResponse({
    type: TransactionResponse,
    description:
      'Current status. While PENDING it asks the gateway and updates the transaction.',
  })
  @ApiNotFoundResponse({ description: 'Unknown or malformed id' })
  async status(
    @Param('id', new ParseIdPipe()) id: string,
    @GrantedTransactionId() granted: string,
  ) {
    // A valid key for another purchase answers like a missing one: no existence oracle.
    if (granted !== id) throw new NotFoundException('Not found');
    return toTransactionResponse(await respond(this.sync.execute(id)));
  }
}
