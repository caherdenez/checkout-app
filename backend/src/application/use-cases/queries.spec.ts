import { errAsync, okAsync } from 'neverthrow';
import {
  FakeCustomers,
  FakeDeliveries,
  FakeGateway,
  FakeProducts,
  FakeTransactions,
  World,
} from '../../../test/fakes/in-memory';
import { DomainError } from '../../domain/errors';
import { ResolveStalePending } from './resolve-stale-pending';
import { SyncTransactionStatus } from './sync-transaction-status';
import {
  GetCustomer,
  GetDelivery,
  GetPaymentTerms,
  GetProduct,
  GetProducts,
} from './queries';

const world = new World();
world.products.set('p1', {
  id: 'p1',
  name: 'n',
  description: 'd',
  priceInPesos: 1,
  stock: 1,
  imageUrl: 'u',
});
world.customers.set('c1', {
  id: 'c1',
  email: 'a@b.co',
  fullName: 'Ana',
  phone: '300',
});
world.deliveries.set('d1', {
  id: 'd1',
  transactionId: 't1',
  address: 'a',
  city: 'c',
  region: 'r',
  postalCode: '1',
  status: 'PENDING',
});

// Nothing is stale in these tests.
const noStale = { execute: () => okAsync(0) } as unknown as ResolveStalePending;

describe('query use cases', () => {
  it('GetProducts and GetProduct', async () => {
    const products = new FakeProducts(world);
    expect(
      (await new GetProducts(products, noStale).execute())._unsafeUnwrap(),
    ).toHaveLength(1);
    expect(
      (await new GetProduct(products, noStale).execute('p1'))._unsafeUnwrap()
        .id,
    ).toBe('p1');
    expect(
      (await new GetProduct(products, noStale).execute('x'))._unsafeUnwrapErr()
        .type,
    ).toBe('NOT_FOUND');
  });
  it('product reads resolve stale reservations first, so the stock they show is real', async () => {
    const w = new World();
    w.products.set('p1', {
      id: 'p1',
      name: 'n',
      description: 'd',
      priceInPesos: 100_000,
      stock: 3,
      imageUrl: 'u',
    });
    const transactions = new FakeTransactions(w);
    const gateway = new FakeGateway();
    const now = new Date('2026-11-29T12:00:00Z');
    const stale = new ResolveStalePending(
      transactions,
      new SyncTransactionStatus(transactions, gateway, () => now),
      () => now,
    );
    const tx = (
      await transactions.create(
        {
          reference: 'r1',
          productId: 'p1',
          customerId: 'c1',
          quantity: 2,
          subtotalInPesos: 1,
          baseFeeInPesos: 1,
          deliveryFeeInPesos: 1,
          totalInPesos: 3,
        },
        { address: 'a', city: 'c', region: 'r', postalCode: '1' },
      )
    )._unsafeUnwrap();
    w.transactions.get(tx.id)!.createdAt = new Date('2020-01-01');
    w.transactions.get(tx.id)!.gatewayTransactionId = 'gw-1';
    gateway.get = () =>
      okAsync({
        gatewayTransactionId: 'gw-1',
        reference: 'r1',
        status: 'DECLINED',
        amountInPesos: 3,
        currency: 'COP',
      });

    expect(w.products.get('p1')!.stock).toBe(1); // 2 of 3 reserved by the abandoned payment
    expect(
      (
        await new GetProducts(new FakeProducts(w), stale).execute()
      )._unsafeUnwrap()[0].stock,
    ).toBe(3);
  });
  it('product reads still answer when resolving stale reservations fails', async () => {
    const failing = {
      execute: () => errAsync(DomainError.persistence()),
    } as unknown as ResolveStalePending;
    const products = new FakeProducts(world);
    expect(
      (await new GetProducts(products, failing).execute())._unsafeUnwrap(),
    ).toHaveLength(1);
    expect(
      (await new GetProduct(products, failing).execute('p1'))._unsafeUnwrap()
        .id,
    ).toBe('p1');
  });
  it('GetCustomer', async () => {
    expect(
      (
        await new GetCustomer(new FakeCustomers(world)).execute('c1')
      )._unsafeUnwrap().email,
    ).toBe('a@b.co');
    expect(
      (
        await new GetCustomer(new FakeCustomers(world)).execute('x')
      )._unsafeUnwrapErr().type,
    ).toBe('NOT_FOUND');
  });
  it('GetDelivery', async () => {
    expect(
      (
        await new GetDelivery(new FakeDeliveries(world)).execute('d1')
      )._unsafeUnwrap().id,
    ).toBe('d1');
    expect(
      (
        await new GetDelivery(new FakeDeliveries(world)).execute('x')
      )._unsafeUnwrapErr().type,
    ).toBe('NOT_FOUND');
  });
  it('GetPaymentTerms returns both contracts to show the customer', async () => {
    const terms = (
      await new GetPaymentTerms(new FakeGateway()).execute()
    )._unsafeUnwrap();
    expect(terms.terms.permalink).toBe('https://terms.test/a');
    expect(terms.personalDataAuth.permalink).toBe('https://terms.test/b');
  });
});
