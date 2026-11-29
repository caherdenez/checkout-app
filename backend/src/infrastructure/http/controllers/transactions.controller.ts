import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Logger,
  NotFoundException,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiHeader,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiSecurity,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CreateTransaction } from '../../../application/use-cases/create-transaction';
import {
  GetTransaction,
  RecoverTransaction,
} from '../../../application/use-cases/queries';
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
  private readonly logger = new Logger(TransactionsController.name);

  constructor(
    @Inject(CreateTransaction) private readonly create: CreateTransaction,
    @Inject(SyncTransactionStatus) private readonly sync: SyncTransactionStatus,
    @Inject(GetTransaction) private readonly getTx: GetTransaction,
    @Inject(RecoverTransaction) private readonly recoverTx: RecoverTransaction,
    @Inject(AccessKeys) private readonly accessKeys: AccessKeys,
  ) {}

  @Post()
  @ApiCreatedResponse({
    type: CreatedTransactionResponse,
    description:
      'Creates the payment and returns it (usually PENDING: poll POST /transactions/:id/sync). A DECLINED payment is a normal 201 with status DECLINED. Retrying with the same idempotencyKey returns the same transaction.',
  })
  @ApiBadRequestResponse({
    description: 'Invalid body, or unexpected fields such as card data',
  })
  @ApiNotFoundResponse({ description: 'Unknown product' })
  @ApiConflictResponse({ description: 'Out of stock' })
  @ApiBadGatewayResponse({
    description: 'A confirmed gateway rejection includes code GATEWAY_REJECTED',
  })
  @ApiOkResponse({
    type: CreatedTransactionResponse,
    description:
      'Idempotent retry: the purchase already existed, so nothing was created and the same transaction is returned',
  })
  async createTransaction(
    @Body() body: CreateTransactionDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tx = await respond(this.create.execute(body));
    this.logger.log({
      event: 'payment.create.result',
      transactionId: tx.id,
      status: tx.status,
      replayed: tx.replayed,
    });
    res.status(tx.replayed ? HttpStatus.OK : HttpStatus.CREATED);
    return toCreatedTransactionResponse(tx, this.accessKeys.issue(tx.id));
  }

  @Get('recover')
  @ApiHeader({
    name: 'x-idempotency-key',
    description: 'The idempotencyKey the checkout used in POST /transactions',
  })
  @ApiOkResponse({
    type: CreatedTransactionResponse,
    description:
      'The purchase started with that key, with its access key: lets a client that lost the POST response (refresh, network) resume without paying again',
  })
  @ApiNotFoundResponse({ description: 'No purchase was created with that key' })
  async recover(@Headers('x-idempotency-key') key: string | undefined) {
    // Header, not query: URLs end up in logs, and this key is the proof of ownership.
    const tx = await respond(this.recoverTx.execute(key ?? ''));
    return toCreatedTransactionResponse(tx, this.accessKeys.issue(tx.id));
  }

  @Get(':id')
  @UseGuards(AccessKeyGuard)
  @ApiSecurity('checkout-key')
  @ApiUnauthorizedResponse({ description: 'Missing or invalid access key' })
  @ApiOkResponse({
    type: TransactionResponse,
    description:
      'The transaction as stored. A pure read: it never asks the gateway nor changes anything; use POST /transactions/:id/sync to update a PENDING one.',
  })
  @ApiNotFoundResponse({ description: 'Unknown or malformed id' })
  async status(
    @Param('id', new ParseIdPipe()) id: string,
    @GrantedTransactionId() granted: string,
  ) {
    // A valid key for another purchase answers like a missing one: no existence oracle.
    if (granted !== id) throw new NotFoundException('Not found');
    return toTransactionResponse(await respond(this.getTx.execute(id)));
  }

  @Post(':id/sync')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AccessKeyGuard)
  @ApiSecurity('checkout-key')
  @ApiUnauthorizedResponse({ description: 'Missing or invalid access key' })
  @ApiOkResponse({
    type: TransactionResponse,
    description:
      'Reconciles a PENDING transaction with the gateway (it may approve, decline, release stock or confirm the delivery) and returns it. A final one is returned unchanged.',
  })
  @ApiNotFoundResponse({ description: 'Unknown or malformed id' })
  async syncStatus(
    @Param('id', new ParseIdPipe()) id: string,
    @GrantedTransactionId() granted: string,
  ) {
    if (granted !== id) throw new NotFoundException('Not found');
    const tx = await respond(this.sync.execute(id));
    if (tx.status !== 'PENDING') {
      this.logger.log({
        event: 'payment.sync.result',
        transactionId: tx.id,
        status: tx.status,
      });
    }
    return toTransactionResponse(tx);
  }
}
