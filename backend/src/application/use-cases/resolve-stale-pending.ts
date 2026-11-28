import { okAsync, type ResultAsync } from 'neverthrow';
import type { DomainError } from '../../domain/errors';
import { PENDING_TTL_MS } from '../../domain/sync-rules';
import type { TransactionRepository } from '../ports';
import type { SyncTransactionStatus } from './sync-transaction-status';

const BATCH = 10;

/**
 * Lazy expiry. A PENDING transaction holds stock, and nobody may come back to sync it (closed tab).
 * Instead of a background job, reads that depend on stock call this first: it syncs the transactions
 * that have been PENDING for too long, one at a time, and returns how many it looked at.
 * A failure on one of them never stops the rest.
 */
export class ResolveStalePending {
  constructor(
    private readonly transactions: TransactionRepository,
    private readonly sync: SyncTransactionStatus,
    private readonly now: () => Date = () => new Date(),
  ) {}

  execute(): ResultAsync<number, DomainError> {
    const olderThan = new Date(this.now().getTime() - PENDING_TTL_MS);
    return this.transactions
      .findStalePending(olderThan, BATCH)
      .andThen((stale) =>
        stale.reduce<ResultAsync<number, DomainError>>(
          (done, tx) =>
            done.andThen((count) =>
              this.sync
                .execute(tx.id)
                .map(() => count + 1)
                .orElse(() => okAsync(count)),
            ),
          okAsync(0),
        ),
      );
  }
}
