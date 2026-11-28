import { ResultAsync, errAsync, okAsync } from 'neverthrow';
import {
  FakeGateway,
  FakeTransactions,
  World,
} from '../../../test/fakes/in-memory';
import { DomainError } from '../../domain/errors';
import { PENDING_TTL_MS } from '../../domain/sync-rules';
import {
  MAX_RUN_MS,
  MIN_INTERVAL_MS,
  ResolveStalePending,
} from './resolve-stale-pending';
import { SyncTransactionStatus } from './sync-transaction-status';

const PRODUCT = '11111111-1111-4111-8111-111111111111';
let clockMs = new Date('2026-11-29T12:00:00Z').getTime();
const clock = () => new Date(clockMs);
const NOW = new Date(clockMs);
const delivery = { address: 'a', city: 'c', region: 'r', postalCode: '1' };

const setup = () => {
  const world = new World();
  world.products.set(PRODUCT, {
    id: PRODUCT,
    name: 'K',
    description: 'd',
    priceInPesos: 100_000,
    stock: 10,
    imageUrl: 'u',
  });
  const transactions = new FakeTransactions(world);
  const gateway = new FakeGateway();
  const sync = new SyncTransactionStatus(transactions, gateway, clock);
  const resolve = new ResolveStalePending(transactions, sync, clock);
  const place = async (
    reference: string,
    ageMs: number,
    gatewayId = `gw-${reference}`,
  ) => {
    const tx = (
      await transactions.create(
        {
          reference,
          productId: PRODUCT,
          quantity: 1,
          subtotalInPesos: 100_000,
          baseFeeInPesos: 3_000,
          deliveryFeeInPesos: 8_000,
          totalInPesos: 111_000,
        },
        { email: 'a@b.co', fullName: 'Ana', phone: '300' },
        delivery,
      )
    )._unsafeUnwrap();
    const stored = world.transactions.get(tx.id)!;
    stored.createdAt = new Date(NOW.getTime() - ageMs);
    stored.gatewayTransactionId = gatewayId;
    return stored;
  };
  const answer =
    (status: 'APPROVED' | 'DECLINED' | 'PENDING') => (id: string) =>
      okAsync({
        gatewayTransactionId: id,
        reference: id.replace('gw-', ''),
        status,
        amountInPesos: 111_000,
        currency: 'COP',
      });
  return {
    world,
    gateway,
    resolve,
    place,
    answer,
    stock: () => world.products.get(PRODUCT)!.stock,
  };
};

beforeEach(() => {
  clockMs = NOW.getTime();
});

describe('ResolveStalePending', () => {
  it('syncs only transactions that have been PENDING longer than the TTL', async () => {
    const { resolve, place, gateway, answer, stock } = setup();
    const old = await place('old', PENDING_TTL_MS + 1);
    const fresh = await place('fresh', 1000);
    gateway.get = answer('DECLINED');
    expect((await resolve.execute())._unsafeUnwrap()).toBe(1);
    expect(old.status).toBe('DECLINED');
    expect(fresh.status).toBe('PENDING');
    expect(stock()).toBe(9); // only the old reservation came back
  });

  it('keeps going when one of them cannot be resolved', async () => {
    const { resolve, place, gateway, answer } = setup();
    const broken = await place('broken', PENDING_TTL_MS + 5000);
    const good = await place('good', PENDING_TTL_MS + 1000);
    gateway.get = (id) =>
      id === 'gw-broken'
        ? errAsync(DomainError.gateway('rejected (401)'))
        : answer('APPROVED')(id);
    expect((await resolve.execute())._unsafeUnwrap()).toBe(1);
    expect(broken.status).toBe('PENDING');
    expect(good.status).toBe('APPROVED');
  });

  it('does nothing when there are no stale transactions', async () => {
    const { resolve, gateway } = setup();
    expect((await resolve.execute())._unsafeUnwrap()).toBe(0);
    expect(gateway.calls).toEqual([]);
  });

  it('uses the real clock by default', async () => {
    const { world, gateway } = setup();
    const transactions = new FakeTransactions(world);
    const real = new ResolveStalePending(
      transactions,
      new SyncTransactionStatus(transactions, gateway),
    );
    expect((await real.execute())._unsafeUnwrap()).toBe(0);
  });

  it('stops taking new transactions after the maximum run time', async () => {
    const { resolve, place, gateway, answer } = setup();
    await place('a', PENDING_TTL_MS + 3000);
    await place('b', PENDING_TTL_MS + 2000);
    await place('c', PENDING_TTL_MS + 1000);
    gateway.get = (id) => {
      clockMs += 15_000; // every gateway call is slow
      return answer('DECLINED')(id);
    };
    expect((await resolve.execute())._unsafeUnwrap()).toBe(2);
    expect(gateway.calls).toHaveLength(2);
  });

  describe('trigger (background)', () => {
    const tick = () => new Promise((r) => setTimeout(r, 10));

    it('returns immediately and reconciles in the background', async () => {
      const { resolve, place, gateway, answer } = setup();
      const old = await place('old', PENDING_TTL_MS + 1);
      gateway.get = answer('DECLINED');
      expect(resolve.trigger()).toBeUndefined();
      await tick();
      expect(old.status).toBe('DECLINED');
    });

    it('runs at most once per interval', async () => {
      const { resolve, place, gateway } = setup();
      await place('old', PENDING_TTL_MS + 1);
      gateway.get = () => errAsync(DomainError.gateway('unreachable', true)); // stays PENDING
      resolve.trigger();
      await tick();
      resolve.trigger();
      resolve.trigger();
      await tick();
      expect(gateway.calls).toEqual(['get']);
      clockMs += MIN_INTERVAL_MS;
      resolve.trigger();
      await tick();
      expect(gateway.calls).toEqual(['get', 'get']);
    });

    it('never runs two reconciliations at once, even after the interval', async () => {
      const { resolve, place, gateway } = setup();
      await place('old', PENDING_TTL_MS + 1);
      gateway.get = () => new ResultAsync(new Promise(() => undefined)); // never answers
      resolve.trigger();
      await tick();
      clockMs += MIN_INTERVAL_MS * 5;
      resolve.trigger();
      await tick();
      expect(gateway.calls).toEqual(['get']);
    });

    it('the run limit constant is shorter than the interval', () => {
      expect(MAX_RUN_MS).toBeLessThan(MIN_INTERVAL_MS);
    });
  });
});
