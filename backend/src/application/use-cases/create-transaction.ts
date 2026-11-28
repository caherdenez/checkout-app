import { errAsync, okAsync, type ResultAsync } from 'neverthrow';
import type { Fees } from '../../domain/pricing';
import { calculateAmounts, ensureStock } from '../../domain/pricing';
import { verifyGatewayTransaction } from '../../domain/sync-rules';
import type { Transaction } from '../../domain/entities';
import { DomainError } from '../../domain/errors';
import type {
  CustomerRepository,
  PaymentGateway,
  ProductRepository,
  TransactionRepository,
} from '../ports';
import {
  validateCreateTransaction,
  type CreateTransactionCommand,
} from './create-transaction.command';

export const CURRENCY = 'COP';

type Valid = CreateTransactionCommand;

/**
 * Command use case, written as one railway: every step is an `andThen`, so the first failure
 * skips the rest and travels as a typed DomainError. Nothing throws.
 *
 *   validate -> existing by reference? -> product -> stock -> customer -> amounts
 *            -> reserve + create PENDING -> gateway (with the two accepted tokens) -> store gateway id/status
 *   a definitive gateway failure takes the compensation branch (ERROR + stock released).
 */
export class CreateTransaction {
  constructor(
    private readonly products: ProductRepository,
    private readonly customers: CustomerRepository,
    private readonly transactions: TransactionRepository,
    private readonly gateway: PaymentGateway,
    private readonly fees: Fees,
  ) {}

  execute(
    command: CreateTransactionCommand,
  ): ResultAsync<Transaction, DomainError> {
    return validateCreateTransaction(command).asyncAndThen((valid) =>
      // A retry (double click, refresh, network) returns the transaction already created.
      this.transactions
        .findByReference(valid.idempotencyKey)
        .andThen((existing) =>
          existing
            ? this.replay(existing, valid)
            : this.place(valid).orElse((error) =>
                this.existingOnConflict(valid, error),
              ),
        ),
    );
  }

  /**
   * Two requests with the same key can both miss the lookup; the unique reference then rejects the
   * second one. That is not a failure of the purchase: it exists, so return it. The stock the
   * failed attempt reserved was rolled back with its database transaction.
   */
  private existingOnConflict(
    v: Valid,
    error: DomainError,
  ): ResultAsync<Transaction, DomainError> {
    return error.type === 'PERSISTENCE_ERROR'
      ? this.transactions
          .findByReference(v.idempotencyKey)
          .andThen((found) => (found ? this.replay(found, v) : errAsync(error)))
      : errAsync(error);
  }

  /**
   * An idempotency key identifies ONE purchase. Reusing it for another product, quantity or
   * customer is a client bug; returning the old purchase would make the user believe the new one
   * was processed, so it is refused instead.
   */
  private replay(
    existing: Transaction,
    v: Valid,
  ): ResultAsync<Transaction, DomainError> {
    return this.customers
      .findById(existing.customerId)
      .andThen((customer) =>
        existing.productId === v.productId &&
        existing.quantity === v.quantity &&
        customer.email === v.customer.email
          ? okAsync(existing)
          : errAsync(
              DomainError.conflict(
                'idempotencyKey was already used for a different purchase',
              ),
            ),
      );
  }

  private place(v: Valid): ResultAsync<Transaction, DomainError> {
    return this.products
      .findById(v.productId)
      .andThen((product) => ensureStock(product, v.quantity))
      .andThen((product) =>
        this.customers
          .upsertByEmail(v.customer)
          .map((customer) => ({ product, customer })),
      )
      .andThen(({ product, customer }) =>
        // One DB transaction: reserves the stock and stores the PENDING transaction + delivery.
        this.transactions.create(
          {
            reference: v.idempotencyKey,
            productId: product.id,
            customerId: customer.id,
            quantity: v.quantity,
            ...calculateAmounts(product.priceInPesos, v.quantity, this.fees),
          },
          v.delivery,
        ),
      )
      .andThen((transaction) => this.charge(transaction, v));
  }

  private charge(
    tx: Transaction,
    v: Valid,
  ): ResultAsync<Transaction, DomainError> {
    return (
      this.gateway
        .createTransaction({
          reference: tx.reference,
          amountInPesos: tx.totalInPesos,
          currency: CURRENCY,
          customerEmail: v.customer.email,
          cardToken: v.cardToken,
          acceptanceToken: v.acceptanceToken,
          personalDataAuthToken: v.personalDataAuthToken,
        })
        // The answer must describe THIS payment before it is allowed to close the transaction and
        // release stock. An inconsistent one is not trusted: the payment may exist, so it stays
        // PENDING and SyncTransactionStatus (which verifies too) resolves it by reference.
        .andThen((gw) =>
          verifyGatewayTransaction(tx, gw, CURRENCY).match(
            // Only SyncTransactionStatus approves: an immediate APPROVED is stored as PENDING + gateway id.
            (verified) =>
              this.transactions.updateStatus(
                tx.id,
                verified.status === 'APPROVED' ? 'PENDING' : verified.status,
                verified.gatewayTransactionId,
              ),
            () => okAsync(tx),
          ),
        )
        .orElse((error) => this.compensate(tx, error))
    );
  }

  /**
   * - ambiguous gateway outcome (timeout, 5xx...): the payment may exist, so it stays PENDING and
   *   the sync resolves it by reference.
   * - definitive gateway rejection: ERROR, stock released, error still travels the railway.
   * - anything else (e.g. persistence failing after the call): leave it PENDING for the sync.
   */
  private compensate(
    tx: Transaction,
    error: DomainError,
  ): ResultAsync<Transaction, DomainError> {
    if (error.type !== 'GATEWAY_ERROR') return errAsync(error);
    if (error.ambiguous) return okAsync(tx);
    return this.transactions
      .updateStatus(tx.id, 'ERROR')
      .andThen(() => errAsync(error));
  }
}
