import { errAsync, okAsync, type ResultAsync } from 'neverthrow';
import type { GatewayTransaction, Transaction } from '../../domain/entities';
import type { DomainError } from '../../domain/errors';
import {
  SYNC_MIN_INTERVAL_MS,
  attemptsExhausted,
  isStale,
  verifyGatewayTransaction,
} from '../../domain/sync-rules';
import type { PaymentGateway, TransactionRepository } from '../ports';
import { CURRENCY } from './create-transaction';

/**
 * The only place a payment becomes APPROVED, written as one railway. It is idempotent: a final
 * transaction is returned untouched, so polling, retries and concurrent syncs are harmless.
 *
 *   find -> final? return it
 *        -> ask the gateway (by gateway id, or by reference when we never got one)
 *        -> verify reference, amount and currency (mismatch: ERROR, never approve)
 *        -> APPROVED: approve | DECLINED/VOIDED/ERROR: close and release the stock
 *           PENDING at the gateway: stay PENDING, stock kept (it may still be charged)
 *           unknown to the gateway: count an attempt; too many attempts or too old: ERROR + release
 *   gateway unreachable (ambiguous): keep the current state, try again on the next sync
 */
export class SyncTransactionStatus {
  constructor(
    private readonly transactions: TransactionRepository,
    private readonly gateway: PaymentGateway,
    private readonly now: () => Date = () => new Date(),
  ) {}

  execute(id: string): ResultAsync<Transaction, DomainError> {
    return this.transactions.findById(id).andThen((tx) =>
      tx.status !== 'PENDING'
        ? okAsync(tx)
        : this.lookup(tx)
            .andThen((gw) => this.apply(tx, gw))
            .orElse((error) => this.tolerate(tx, error)),
    );
  }

  private lookup(
    tx: Transaction,
  ): ResultAsync<GatewayTransaction | null, DomainError> {
    return tx.gatewayTransactionId
      ? this.gateway.getTransaction(tx.gatewayTransactionId)
      : this.gateway.findByReference(tx.reference);
  }

  private apply(
    tx: Transaction,
    gw: GatewayTransaction | null,
  ): ResultAsync<Transaction, DomainError> {
    if (gw === null) return this.unknownToGateway(tx);
    return verifyGatewayTransaction(tx, gw, CURRENCY).match(
      (verified) => this.settle(tx, verified),
      // The gateway describes another payment: never approve on inconsistent data.
      () => this.transactions.updateStatus(tx.id, 'ERROR'),
    );
  }

  private settle(
    tx: Transaction,
    gw: GatewayTransaction,
  ): ResultAsync<Transaction, DomainError> {
    switch (gw.status) {
      case 'APPROVED':
        return this.transactions.approve(tx.id, gw.gatewayTransactionId);
      case 'PENDING':
        return this.keepPending(tx, gw.gatewayTransactionId);
      default: // DECLINED, VOIDED or ERROR: closes it and releases the reserved stock
        return this.transactions.updateStatus(
          tx.id,
          gw.status,
          gw.gatewayTransactionId,
        );
    }
  }

  /**
   * The gateway KNOWS this payment and says it is still PENDING: it may yet be approved and charged,
   * so the reservation is never released here, however long it takes. It only records the attempt
   * and remembers the gateway id.
   */
  private keepPending(
    tx: Transaction,
    gatewayTransactionId: string,
  ): ResultAsync<Transaction, DomainError> {
    return this.transactions
      .registerSyncAttempt(tx.id, this.now(), SYNC_MIN_INTERVAL_MS)
      .andThen((counted) =>
        counted.status === 'PENDING' && !counted.gatewayTransactionId
          ? this.transactions.updateStatus(
              tx.id,
              'PENDING',
              gatewayTransactionId,
            )
          : okAsync(counted),
      );
  }

  /**
   * The gateway has no payment with our reference: the create call never arrived. Only then, after
   * enough attempts or too much time, is it safe to close it as ERROR and release the stock.
   */
  private unknownToGateway(
    tx: Transaction,
  ): ResultAsync<Transaction, DomainError> {
    const now = this.now();
    return this.transactions
      .registerSyncAttempt(tx.id, now, SYNC_MIN_INTERVAL_MS)
      .andThen((counted) =>
        counted.status === 'PENDING' &&
        (attemptsExhausted(counted.syncAttempts) ||
          isStale(counted.createdAt, now))
          ? this.transactions.updateStatus(tx.id, 'ERROR')
          : okAsync(counted),
      );
  }

  /**
   * A gateway that cannot be reached says nothing about the payment: keep it as is and retry on the
   * next sync. Any other error (e.g. rejected credentials) must be visible, so it travels on.
   */
  private tolerate(
    tx: Transaction,
    error: DomainError,
  ): ResultAsync<Transaction, DomainError> {
    return error.type === 'GATEWAY_ERROR' && error.ambiguous
      ? okAsync(tx)
      : errAsync(error);
  }
}
