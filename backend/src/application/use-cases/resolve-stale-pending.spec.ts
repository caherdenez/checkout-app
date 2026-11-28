import { errAsync, okAsync } from 'neverthrow';
import {
  FakeGateway,
  FakeTransactions,
  World,
} from '../../../test/fakes/in-memory';
import { DomainError } from '../../domain/errors';
import { PENDING_TTL_MS } from '../../domain/sync-rules';
import { ResolveStalePending } from './resolve-stale-pending';
import { SyncTransactionStatus } from './sync-transaction-status';

const PRODUCT = '11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-11-29T12:00:00Z');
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
  const sync = new SyncTransactionStatus(transactions, gateway, () => NOW);
  const resolve = new ResolveStalePending(transactions, sync, () => NOW);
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
          customerId: 'c1',
          quantity: 1,
          subtotalInPesos: 100_000,
          baseFeeInPesos: 3_000,
          deliveryFeeInPesos: 8_000,
          totalInPesos: 111_000,
        },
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
});
