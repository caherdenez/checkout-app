import type { GatewayTransaction, Transaction } from './entities';
import {
  PENDING_TTL_MS,
  SYNC_MAX_ATTEMPTS,
  SYNC_MIN_INTERVAL_MS,
  attemptsExhausted,
  isStale,
  shouldCountAttempt,
  verifyGatewayTransaction,
} from './sync-rules';

const local = {
  reference: 'ref-1',
  totalInPesos: 211_000,
  gatewayTransactionId: null,
} as Transaction;
const gateway: GatewayTransaction = {
  gatewayTransactionId: 'gw-1',
  reference: 'ref-1',
  status: 'APPROVED',
  amountInPesos: 211_000,
  currency: 'COP',
};

describe('verifyGatewayTransaction', () => {
  it('accepts data that matches the local transaction', () => {
    expect(
      verifyGatewayTransaction(local, gateway, 'COP')._unsafeUnwrap(),
    ).toBe(gateway);
    expect(
      verifyGatewayTransaction(
        { ...local, gatewayTransactionId: 'gw-1' },
        gateway,
        'COP',
      ).isOk(),
    ).toBe(true);
  });
  it.each([
    ['another reference', { reference: 'ref-2' }],
    ['another amount', { amountInPesos: 1 }],
    ['another currency', { currency: 'USD' }],
    ['another gateway id', { gatewayTransactionId: 'gw-2' }],
  ])('rejects %s as a definitive error', (_name, over) => {
    const stored = { ...local, gatewayTransactionId: 'gw-1' };
    expect(
      verifyGatewayTransaction(
        stored,
        { ...gateway, ...over },
        'COP',
      )._unsafeUnwrapErr(),
    ).toEqual({
      type: 'GATEWAY_ERROR',
      message: 'payment gateway data does not match the transaction',
      ambiguous: false,
    });
  });
});

describe('attempt policy', () => {
  const now = new Date('2026-11-29T10:00:00Z');
  it('counts the first attempt and then at most one per interval', () => {
    expect(shouldCountAttempt(null, now)).toBe(true);
    expect(
      shouldCountAttempt(
        new Date(now.getTime() - SYNC_MIN_INTERVAL_MS + 1),
        now,
      ),
    ).toBe(false);
    expect(
      shouldCountAttempt(new Date(now.getTime() - SYNC_MIN_INTERVAL_MS), now),
    ).toBe(true);
  });
  it('is exhausted at the maximum', () => {
    expect(attemptsExhausted(SYNC_MAX_ATTEMPTS - 1)).toBe(false);
    expect(attemptsExhausted(SYNC_MAX_ATTEMPTS)).toBe(true);
  });
  it('flags PENDING transactions older than the TTL as stale', () => {
    expect(isStale(new Date(now.getTime() - PENDING_TTL_MS + 1), now)).toBe(
      false,
    );
    expect(isStale(new Date(now.getTime() - PENDING_TTL_MS), now)).toBe(true);
  });
});
