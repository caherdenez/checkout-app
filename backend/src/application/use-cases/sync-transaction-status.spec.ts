import { errAsync, okAsync } from 'neverthrow';
import {
  FakeGateway,
  FakeTransactions,
  World,
} from '../../../test/fakes/in-memory';
import type {
  GatewayTransaction,
  TransactionStatus,
} from '../../domain/entities';
import { DomainError } from '../../domain/errors';
import {
  PENDING_TTL_MS,
  SYNC_MAX_ATTEMPTS,
  SYNC_MIN_INTERVAL_MS,
} from '../../domain/sync-rules';
import { SyncTransactionStatus } from './sync-transaction-status';

const PRODUCT = '11111111-1111-4111-8111-111111111111';
const delivery = { address: 'a', city: 'c', region: 'r', postalCode: '1' };

const setup = () => {
  const world = new World();
  world.products.set(PRODUCT, {
    id: PRODUCT,
    name: 'Keyboard',
    description: 'd',
    priceInPesos: 100_000,
    stock: 5,
    imageUrl: 'u',
  });
  const transactions = new FakeTransactions(world);
  const gateway = new FakeGateway();
  const clock = { now: new Date('2026-11-29T12:00:00Z') };
  const sync = new SyncTransactionStatus(
    transactions,
    gateway,
    () => clock.now,
  );

  const place = async (gatewayTransactionId?: string) => {
    const tx = (
      await transactions.create(
        {
          reference: 'ref-1',
          productId: PRODUCT,
          quantity: 2,
          subtotalInPesos: 200_000,
          baseFeeInPesos: 3_000,
          deliveryFeeInPesos: 8_000,
          totalInPesos: 211_000,
        },
        { email: 'a@b.co', fullName: 'Ana', phone: '300' },
        delivery,
      )
    )._unsafeUnwrap();
    const stored = world.transactions.get(tx.id)!;
    stored.createdAt = clock.now;
    if (gatewayTransactionId)
      stored.gatewayTransactionId = gatewayTransactionId;
    return tx.id;
  };
  const report = (over: Partial<GatewayTransaction> = {}) =>
    okAsync<GatewayTransaction, DomainError>({
      gatewayTransactionId: 'gw-1',
      reference: 'ref-1',
      status: 'APPROVED',
      amountInPesos: 211_000,
      currency: 'COP',
      ...over,
    });
  const tx = (id: string) => world.transactions.get(id)!;
  const stock = () => world.products.get(PRODUCT)!.stock;
  const advance = (ms: number) =>
    (clock.now = new Date(clock.now.getTime() + ms));
  return {
    world,
    transactions,
    gateway,
    sync,
    place,
    report,
    tx,
    stock,
    advance,
  };
};

describe('SyncTransactionStatus railway', () => {
  it('unknown transaction: NOT_FOUND, the gateway is not called', async () => {
    const { sync, gateway } = setup();
    expect((await sync.execute('missing'))._unsafeUnwrapErr().type).toBe(
      'NOT_FOUND',
    );
    expect(gateway.calls).toEqual([]);
  });

  it.each(['APPROVED', 'DECLINED', 'VOIDED', 'ERROR'] as TransactionStatus[])(
    'a %s transaction is final: returned untouched, the gateway is not called',
    async (status) => {
      const { sync, gateway, place, tx } = setup();
      const id = await place();
      tx(id).status = status;
      expect((await sync.execute(id))._unsafeUnwrap().status).toBe(status);
      expect(gateway.calls).toEqual([]);
    },
  );

  it('gateway APPROVED (id known): approves, keeps the reservation, asks by id', async () => {
    const { sync, gateway, place, report, stock } = setup();
    const id = await place('gw-1');
    gateway.get = () => report();
    expect((await sync.execute(id))._unsafeUnwrap().status).toBe('APPROVED');
    expect(gateway.calls).toEqual(['get']);
    expect(stock()).toBe(3);
  });

  it('gateway APPROVED found by reference: approves and stores the gateway id', async () => {
    const { sync, gateway, place, report } = setup();
    const id = await place();
    gateway.find = () => report({ gatewayTransactionId: 'gw-9' });
    expect((await sync.execute(id))._unsafeUnwrap()).toMatchObject({
      status: 'APPROVED',
      gatewayTransactionId: 'gw-9',
    });
    expect(gateway.calls).toEqual(['find']);
  });

  it('is idempotent: syncing again after approval changes nothing and does not call the gateway', async () => {
    const { sync, gateway, place, report, stock } = setup();
    const id = await place('gw-1');
    gateway.get = () => report();
    await sync.execute(id);
    await sync.execute(id);
    expect(gateway.calls).toEqual(['get']);
    expect(stock()).toBe(3);
  });

  it.each(['DECLINED', 'VOIDED', 'ERROR'] as const)(
    'gateway %s: closes the transaction and releases the stock',
    async (status) => {
      const { sync, gateway, place, report, stock } = setup();
      const id = await place('gw-1');
      gateway.get = () => report({ status });
      expect((await sync.execute(id))._unsafeUnwrap().status).toBe(status);
      expect(stock()).toBe(5);
    },
  );

  it.each([
    ['another amount', { amountInPesos: 1 }],
    ['another currency', { currency: 'USD' }],
    ['another reference', { reference: 'ref-other' }],
  ])(
    'gateway data with %s: ERROR, stock released, never approved',
    async (_name, over) => {
      const { sync, gateway, place, report, stock } = setup();
      const id = await place('gw-1');
      gateway.get = () => report(over);
      expect((await sync.execute(id))._unsafeUnwrap().status).toBe('ERROR');
      expect(stock()).toBe(5);
    },
  );

  it('gateway still PENDING: stays PENDING with the reservation and counts one attempt', async () => {
    const { sync, gateway, place, report, tx, stock } = setup();
    const id = await place('gw-1');
    gateway.get = () => report({ status: 'PENDING' });
    expect((await sync.execute(id))._unsafeUnwrap().status).toBe('PENDING');
    expect(tx(id).syncAttempts).toBe(1);
    expect(stock()).toBe(3);
  });

  it('PENDING found by reference: remembers the gateway id', async () => {
    const { sync, gateway, place, report, tx } = setup();
    const id = await place();
    gateway.find = () =>
      report({ status: 'PENDING', gatewayTransactionId: 'gw-5' });
    await sync.execute(id);
    expect(tx(id).gatewayTransactionId).toBe('gw-5');
  });

  it('fast polling does not exhaust the attempts: at most one is counted per interval', async () => {
    const { sync, gateway, place, report, tx } = setup();
    const id = await place('gw-1');
    gateway.get = () => report({ status: 'PENDING' });
    for (let i = 0; i < 10; i++) await sync.execute(id);
    expect(tx(id)).toMatchObject({ status: 'PENDING', syncAttempts: 1 });
  });

  it('PENDING at the gateway never releases the stock, however many attempts or how long it takes', async () => {
    const { sync, gateway, place, report, tx, stock, advance } = setup();
    const id = await place('gw-1');
    gateway.get = () => report({ status: 'PENDING' });
    for (let i = 0; i < SYNC_MAX_ATTEMPTS + 3; i++) {
      expect((await sync.execute(id))._unsafeUnwrap().status).toBe('PENDING');
      advance(SYNC_MIN_INTERVAL_MS);
    }
    advance(PENDING_TTL_MS * 4); // far beyond the TTL
    expect((await sync.execute(id))._unsafeUnwrap().status).toBe('PENDING');
    expect(tx(id).syncAttempts).toBeGreaterThan(SYNC_MAX_ATTEMPTS);
    expect(stock()).toBe(3); // still reserved: the customer may yet be charged
  });

  it('PENDING at the gateway but approved later: still approves (the stock was never released)', async () => {
    const { sync, gateway, place, report, stock, advance } = setup();
    const id = await place('gw-1');
    gateway.get = () => report({ status: 'PENDING' });
    advance(PENDING_TTL_MS * 2);
    await sync.execute(id);
    gateway.get = () => report({ status: 'APPROVED' });
    expect((await sync.execute(id))._unsafeUnwrap().status).toBe('APPROVED');
    expect(stock()).toBe(3);
  });

  it('unknown to the gateway (the create never arrived): counts attempts, then ERROR and release', async () => {
    const { sync, place, tx, stock, advance } = setup(); // default find() answers null
    const id = await place();
    for (let i = 1; i < SYNC_MAX_ATTEMPTS; i++) {
      expect((await sync.execute(id))._unsafeUnwrap().status).toBe('PENDING');
      advance(SYNC_MIN_INTERVAL_MS);
    }
    expect((await sync.execute(id))._unsafeUnwrap().status).toBe('ERROR');
    expect(tx(id).syncAttempts).toBe(SYNC_MAX_ATTEMPTS);
    expect(stock()).toBe(5);
  });

  it('unknown to the gateway and older than the TTL: ERROR even with few attempts', async () => {
    const { sync, place, stock, advance } = setup(); // default find() answers null
    const id = await place();
    advance(PENDING_TTL_MS);
    expect((await sync.execute(id))._unsafeUnwrap().status).toBe('ERROR');
    expect(stock()).toBe(5);
  });

  it('gateway unreachable (ambiguous): keeps the state, counts nothing, tries again later', async () => {
    const { sync, gateway, place, tx, stock } = setup();
    const id = await place('gw-1');
    gateway.get = () =>
      errAsync(DomainError.gateway('payment gateway unreachable', true));
    expect((await sync.execute(id))._unsafeUnwrap().status).toBe('PENDING');
    expect(tx(id).syncAttempts).toBe(0);
    expect(stock()).toBe(3);
  });

  it('a definitive gateway error (e.g. rejected credentials) is not hidden', async () => {
    const { sync, gateway, place, tx } = setup();
    const id = await place('gw-1');
    gateway.get = () => errAsync(DomainError.gateway('rejected (401)'));
    expect((await sync.execute(id))._unsafeUnwrapErr()).toMatchObject({
      type: 'GATEWAY_ERROR',
      ambiguous: false,
    });
    expect(tx(id).status).toBe('PENDING');
  });

  it('resolved by someone else while counting the attempt: returns the final state', async () => {
    const { sync, gateway, transactions, place, report, tx } = setup();
    const id = await place('gw-1');
    gateway.get = () => report({ status: 'PENDING' });
    const original = transactions.registerSyncAttempt.bind(transactions);
    transactions.registerSyncAttempt = (...args) => {
      tx(id).status = 'APPROVED'; // a concurrent sync approved it first
      return original(...args);
    };
    expect((await sync.execute(id))._unsafeUnwrap().status).toBe('APPROVED');
  });

  it('uses the real clock by default', async () => {
    const { world, transactions, gateway, place, report, tx } = setup();
    const id = await place('gw-1');
    gateway.get = () => report({ status: 'PENDING' });
    tx(id).createdAt = new Date(); // created just now
    const realClock = new SyncTransactionStatus(transactions, gateway);
    expect((await realClock.execute(id))._unsafeUnwrap()).toMatchObject({
      status: 'PENDING',
      syncAttempts: 1,
    });
    expect(world.transactions.size).toBe(1);
  });
});
