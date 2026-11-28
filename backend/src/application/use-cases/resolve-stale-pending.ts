import { okAsync, type ResultAsync } from 'neverthrow';
import type { DomainError } from '../../domain/errors';
import { PENDING_TTL_MS } from '../../domain/sync-rules';
import type { TransactionRepository } from '../ports';
import type { SyncTransactionStatus } from './sync-transaction-status';

const BATCH = 10;
/** One reconciliation at most this often per instance, so reads never pile gateway calls up. */
export const MIN_INTERVAL_MS = 60_000;
/** A run stops taking new transactions after this long (each gateway call has its own timeout). */
export const MAX_RUN_MS = 20_000;

/**
 * Lazy expiry. A PENDING transaction holds stock, and nobody may come back to sync it (closed tab).
 * Instead of a background job, stock reads call `trigger()`: it starts a reconciliation in the
 * background and returns at once, so a slow or unreachable gateway can never slow a read down.
 * The reconciliation syncs the transactions that have been PENDING for too long, one at a time,
 * and a failure on one of them never stops the rest.
 */
export class ResolveStalePending {
  private running = false;
  private lastStart = 0;

  constructor(
    private readonly transactions: TransactionRepository,
    private readonly sync: SyncTransactionStatus,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Fire and forget: never waits, never throws, never runs twice at once. */
  trigger(): void {
    const now = this.now().getTime();
    if (this.running || now - this.lastStart < MIN_INTERVAL_MS) return;
    this.running = true;
    this.lastStart = now;
    const done = () => {
      this.running = false;
    };
    void this.execute().then(done, done);
  }

  execute(): ResultAsync<number, DomainError> {
    const started = this.now().getTime();
    const olderThan = new Date(started - PENDING_TTL_MS);
    return this.transactions
      .findStalePending(olderThan, BATCH)
      .andThen((stale) =>
        stale.reduce<ResultAsync<number, DomainError>>(
          (done, tx) =>
            done.andThen((count) =>
              this.now().getTime() - started >= MAX_RUN_MS
                ? okAsync(count)
                : this.sync
                    .execute(tx.id)
                    .map(() => count + 1)
                    .orElse(() => okAsync(count)),
            ),
          okAsync(0),
        ),
      );
  }
}
