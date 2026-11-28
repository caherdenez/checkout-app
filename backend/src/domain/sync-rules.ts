import { err, ok, type Result } from 'neverthrow';
import type { GatewayTransaction, Transaction } from './entities';
import { DomainError } from './errors';

export const SYNC_MAX_ATTEMPTS = 4;
export const SYNC_MIN_INTERVAL_MS = 5_000;
export const PENDING_TTL_MS = 15 * 60_000;

/**
 * What the gateway reports must describe *this* transaction before we act on it:
 * same reference, same amount (whole pesos), same currency and, when we already stored one,
 * the same gateway id. Any mismatch is a definitive error: never approve on inconsistent data.
 */
export const verifyGatewayTransaction = (
  local: Transaction,
  gateway: GatewayTransaction,
  currency: string,
): Result<GatewayTransaction, DomainError> => {
  const matches =
    gateway.reference === local.reference &&
    gateway.amountInPesos === local.totalInPesos &&
    gateway.currency === currency &&
    (local.gatewayTransactionId === null ||
      local.gatewayTransactionId === gateway.gatewayTransactionId);
  return matches
    ? ok(gateway)
    : err(
        DomainError.gateway(
          'payment gateway data does not match the transaction',
        ),
      );
};

/** A sync attempt is counted at most once per interval, so fast polling cannot exhaust them. */
export const shouldCountAttempt = (
  lastSyncAt: Date | null,
  now: Date,
  minIntervalMs = SYNC_MIN_INTERVAL_MS,
): boolean =>
  lastSyncAt === null || now.getTime() - lastSyncAt.getTime() >= minIntervalMs;

export const attemptsExhausted = (
  syncAttempts: number,
  max = SYNC_MAX_ATTEMPTS,
): boolean => syncAttempts >= max;

/** PENDING transactions older than this are resolved lazily (their stock is reserved). */
export const isStale = (
  createdAt: Date,
  now: Date,
  ttlMs = PENDING_TTL_MS,
): boolean => now.getTime() - createdAt.getTime() >= ttlMs;
