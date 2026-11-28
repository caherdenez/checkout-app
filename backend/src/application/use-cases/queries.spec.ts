import { ResultAsync, ok, okAsync } from 'neverthrow';
import {
  FakeCustomers,
  FakeDeliveries,
  FakeGateway,
  FakeProducts,
  FakeTransactions,
  World,
} from '../../../test/fakes/in-memory';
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
const purchase = (id: string, customerId: string) => ({
  id,
  reference: `ref-${id}`,
  productId: 'p1',
  customerId,
  quantity: 1,
  subtotalInPesos: 1,
  baseFeeInPesos: 1,
  deliveryFeeInPesos: 1,
  totalInPesos: 3,
  status: 'PENDING' as const,
  gatewayTransactionId: null,
  syncAttempts: 0,
  lastSyncAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
});
world.transactions.set('t1', purchase('t1', 'c1'));
world.transactions.set('t2', purchase('t2', 'c2'));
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
const noStale = { trigger: () => undefined };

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
  it('product reads reconcile stale reservations in the background, without waiting for it', async () => {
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
          quantity: 2,
          subtotalInPesos: 1,
          baseFeeInPesos: 1,
          deliveryFeeInPesos: 1,
          totalInPesos: 3,
        },
        { email: 'a@b.co', fullName: 'Ana', phone: '300' },
        { address: 'a', city: 'c', region: 'r', postalCode: '1' },
      )
    )._unsafeUnwrap();
    w.transactions.get(tx.id)!.createdAt = new Date('2020-01-01');
    w.transactions.get(tx.id)!.gatewayTransactionId = 'gw-1';
    const answer = {
      gatewayTransactionId: 'gw-1',
      reference: 'r1',
      status: 'DECLINED' as const,
      amountInPesos: 3,
      currency: 'COP',
    };
    // the gateway answers only when we say so: the read must not depend on it
    let release!: () => void;
    gateway.get = () =>
      new ResultAsync(
        new Promise((resolve) => (release = () => resolve(ok(answer)))),
      );

    const read = await new GetProducts(new FakeProducts(w), stale).execute();
    expect(read._unsafeUnwrap()[0].stock).toBe(1); // answered at once, gateway still pending
    expect(typeof release).toBe('function'); // ...and the reconciliation did start
    release();
    await new Promise((r) => setTimeout(r, 10));
    expect(w.products.get('p1')!.stock).toBe(3); // reservation came back in the background
  });
  it('a gateway that never answers cannot delay product reads', async () => {
    const w = new World();
    w.products.set('p1', {
      id: 'p1',
      name: 'n',
      description: 'd',
      priceInPesos: 1,
      stock: 1,
      imageUrl: 'u',
    });
    const hanging = { trigger: () => undefined };
    const products = new FakeProducts(w);
    expect(
      (await new GetProducts(products, hanging).execute())._unsafeUnwrap(),
    ).toHaveLength(1);
    expect(
      (await new GetProduct(products, hanging).execute('p1'))._unsafeUnwrap()
        .id,
    ).toBe('p1');
  });
  it('GetCustomer returns the customer only to the holder of that purchase', async () => {
    const customers = new FakeCustomers(world);
    const transactions = new FakeTransactions(world);
    const use = new GetCustomer(customers, transactions);
    expect((await use.execute('c1', 't1'))._unsafeUnwrap().email).toBe(
      'a@b.co',
    );
    // a valid purchase of someone else, an unknown purchase and an unknown customer all look the same
    expect((await use.execute('c1', 't2'))._unsafeUnwrapErr().type).toBe(
      'NOT_FOUND',
    );
    expect((await use.execute('c1', 'nope'))._unsafeUnwrapErr().type).toBe(
      'NOT_FOUND',
    );
    expect((await use.execute('x', 't1'))._unsafeUnwrapErr().type).toBe(
      'NOT_FOUND',
    );
  });
  it('GetDelivery returns the delivery only to the holder of that purchase', async () => {
    const use = new GetDelivery(new FakeDeliveries(world));
    expect((await use.execute('d1', 't1'))._unsafeUnwrap().id).toBe('d1');
    expect((await use.execute('d1', 't2'))._unsafeUnwrapErr().type).toBe(
      'NOT_FOUND',
    );
    expect((await use.execute('x', 't1'))._unsafeUnwrapErr().type).toBe(
      'NOT_FOUND',
    );
  });
  it('GetPaymentTerms returns both contracts to show the customer', async () => {
    const terms = (
      await new GetPaymentTerms(new FakeGateway()).execute()
    )._unsafeUnwrap();
    expect(terms.terms.permalink).toBe('https://terms.test/a');
    expect(terms.personalDataAuth.permalink).toBe('https://terms.test/b');
  });
});
