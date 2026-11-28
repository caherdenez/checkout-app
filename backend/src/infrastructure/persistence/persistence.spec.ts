import { eq } from 'drizzle-orm';
import { openTestDb } from '../../../test/test-db';
import type { Db } from './database';
import { DrizzleCustomerRepository } from './customer.repository';
import { DrizzleDeliveryRepository } from './delivery.repository';
import { DrizzleProductRepository } from './product.repository';
import { deliveries, products, transactions } from './schema';
import { seedProducts } from './seed-data';
import { DrizzleTransactionRepository } from './transaction.repository';

const MISSING = '99999999-9999-4999-8999-999999999999';
const delivery = {
  address: 'Calle 1',
  city: 'Bogota',
  region: 'DC',
  postalCode: '110111',
};

let db: Db;
let close: () => Promise<void>;
let productRepo: DrizzleProductRepository;
let customerRepo: DrizzleCustomerRepository;
let deliveryRepo: DrizzleDeliveryRepository;
let txRepo: DrizzleTransactionRepository;

beforeAll(async () => {
  ({ db, close } = await openTestDb());
  productRepo = new DrizzleProductRepository(db);
  customerRepo = new DrizzleCustomerRepository(db);
  deliveryRepo = new DrizzleDeliveryRepository(db);
  txRepo = new DrizzleTransactionRepository(db);
  await db.insert(products).values(seedProducts);
});
afterAll(() => close());

const newTx = async (
  productId: string,
  quantity: number,
  reference: string,
) => {
  const customer = (
    await customerRepo.upsertByEmail({
      email: 'a@b.co',
      fullName: 'Ana',
      phone: '300',
    })
  )._unsafeUnwrap();
  return (
    await txRepo.create(
      {
        reference,
        productId,
        customerId: customer.id,
        quantity,
        subtotalInPesos: 1,
        baseFeeInPesos: 1,
        deliveryFeeInPesos: 1,
        totalInPesos: 3,
      },
      delivery,
    )
  )._unsafeUnwrap();
};

describe('ProductRepository', () => {
  it('lists and finds products', async () => {
    expect((await productRepo.findAll())._unsafeUnwrap()).toHaveLength(
      seedProducts.length,
    );
    expect(
      (await productRepo.findById(seedProducts[0].id))._unsafeUnwrap().name,
    ).toBe(seedProducts[0].name);
  });
  it('returns NOT_FOUND for unknown product', async () => {
    expect((await productRepo.findById(MISSING))._unsafeUnwrapErr().type).toBe(
      'NOT_FOUND',
    );
  });
  it('maps malformed ids to PERSISTENCE_ERROR without details', async () => {
    expect(
      (await productRepo.findById('not-a-uuid'))._unsafeUnwrapErr(),
    ).toEqual({ type: 'PERSISTENCE_ERROR' });
  });
});

describe('CustomerRepository', () => {
  it('upserts by email and finds by id', async () => {
    const first = (
      await customerRepo.upsertByEmail({
        email: 'x@y.co',
        fullName: 'X',
        phone: '1',
      })
    )._unsafeUnwrap();
    const again = (
      await customerRepo.upsertByEmail({
        email: 'x@y.co',
        fullName: 'X2',
        phone: '2',
      })
    )._unsafeUnwrap();
    expect(again.id).toBe(first.id);
    expect(
      (await customerRepo.findById(first.id))._unsafeUnwrap().fullName,
    ).toBe('X2');
  });
  it('returns NOT_FOUND for unknown customer', async () => {
    expect((await customerRepo.findById(MISSING))._unsafeUnwrapErr().type).toBe(
      'NOT_FOUND',
    );
  });
});

const stockOf = async (id: string) =>
  (await productRepo.findById(id))._unsafeUnwrap().stock;

describe('TransactionRepository', () => {
  it('create reserves stock and stores a PENDING transaction with its delivery', async () => {
    const before = await stockOf(seedProducts[1].id);
    const tx = await newTx(seedProducts[1].id, 2, 'ref-create');
    expect(tx.status).toBe('PENDING');
    expect(await stockOf(seedProducts[1].id)).toBe(before - 2);
    expect((await txRepo.findById(tx.id))._unsafeUnwrap().reference).toBe(
      'ref-create',
    );
  });
  it('create fails with OUT_OF_STOCK and leaves nothing behind', async () => {
    const productId = seedProducts[3].id;
    const before = await stockOf(productId);
    const count = async () => (await db.select().from(transactions)).length;
    const txsBefore = await count();
    await expect(newTx(productId, before + 1, 'ref-oos')).rejects.toBeDefined();
    expect(await stockOf(productId)).toBe(before);
    expect(await count()).toBe(txsBefore);
    const customer = (
      await customerRepo.upsertByEmail({
        email: 'a@b.co',
        fullName: 'Ana',
        phone: '300',
      })
    )._unsafeUnwrap();
    const err = (
      await txRepo.create(
        {
          reference: 'ref-oos-2',
          productId,
          customerId: customer.id,
          quantity: before + 1,
          subtotalInPesos: 1,
          baseFeeInPesos: 1,
          deliveryFeeInPesos: 1,
          totalInPesos: 3,
        },
        delivery,
      )
    )._unsafeUnwrapErr();
    expect(err).toEqual({ type: 'OUT_OF_STOCK', productId });
  });
  it('create fails with NOT_FOUND for an unknown product', async () => {
    const customer = (
      await customerRepo.upsertByEmail({
        email: 'a@b.co',
        fullName: 'Ana',
        phone: '300',
      })
    )._unsafeUnwrap();
    const err = (
      await txRepo.create(
        {
          reference: 'ref-nop',
          productId: MISSING,
          customerId: customer.id,
          quantity: 1,
          subtotalInPesos: 1,
          baseFeeInPesos: 1,
          deliveryFeeInPesos: 1,
          totalInPesos: 3,
        },
        delivery,
      )
    )._unsafeUnwrapErr();
    expect(err).toEqual({ type: 'NOT_FOUND', entity: 'Product', id: MISSING });
  });
  it('finds a transaction by reference, or null', async () => {
    const tx = await newTx(seedProducts[1].id, 1, 'ref-by-reference');
    expect(
      (await txRepo.findByReference('ref-by-reference'))._unsafeUnwrap()?.id,
    ).toBe(tx.id);
    expect((await txRepo.findByReference('nope'))._unsafeUnwrap()).toBeNull();
  });
  it('registerSyncAttempt counts at most once per interval and only while PENDING', async () => {
    const tx = await newTx(seedProducts[1].id, 1, 'ref-attempts');
    const t0 = new Date('2026-11-29T10:00:00Z');
    const at = (ms: number) => new Date(t0.getTime() + ms);
    expect(
      (await txRepo.registerSyncAttempt(tx.id, t0, 5000))._unsafeUnwrap()
        .syncAttempts,
    ).toBe(1);
    expect(
      (await txRepo.registerSyncAttempt(tx.id, at(2000), 5000))._unsafeUnwrap()
        .syncAttempts,
    ).toBe(1);
    expect(
      (await txRepo.registerSyncAttempt(tx.id, at(5000), 5000))._unsafeUnwrap(),
    ).toMatchObject({ syncAttempts: 2 });
    await txRepo.updateStatus(tx.id, 'ERROR');
    expect(
      (await txRepo.registerSyncAttempt(tx.id, at(60000), 5000))._unsafeUnwrap()
        .syncAttempts,
    ).toBe(2);
    expect(
      (await txRepo.registerSyncAttempt(MISSING, t0, 5000))._unsafeUnwrapErr()
        .type,
    ).toBe('NOT_FOUND');
  });
  it('findStalePending returns only old PENDING transactions, oldest first', async () => {
    const old = await newTx(seedProducts[1].id, 1, 'ref-stale-old');
    const fresh = await newTx(seedProducts[1].id, 1, 'ref-stale-fresh');
    const done = await newTx(seedProducts[1].id, 1, 'ref-stale-done');
    await db
      .update(transactions)
      .set({ createdAt: new Date('2020-01-01') })
      .where(eq(transactions.id, old.id));
    await db
      .update(transactions)
      .set({ createdAt: new Date('2020-01-02') })
      .where(eq(transactions.id, done.id));
    await txRepo.updateStatus(done.id, 'DECLINED');
    const stale = (
      await txRepo.findStalePending(new Date('2021-01-01'), 10)
    )._unsafeUnwrap();
    expect(stale.map((t) => t.id)).toEqual([old.id]);
    expect(stale.map((t) => t.id)).not.toContain(fresh.id);
    expect(
      (
        await txRepo.findStalePending(new Date('2021-01-01'), 0)
      )._unsafeUnwrap(),
    ).toEqual([]);
  });
  it('returns NOT_FOUND for unknown transaction', async () => {
    expect((await txRepo.findById(MISSING))._unsafeUnwrapErr().type).toBe(
      'NOT_FOUND',
    );
    expect(
      (await txRepo.updateStatus(MISSING, 'ERROR'))._unsafeUnwrapErr().type,
    ).toBe('NOT_FOUND');
    expect((await txRepo.approve(MISSING))._unsafeUnwrapErr().type).toBe(
      'NOT_FOUND',
    );
  });
  it('updateStatus keeps the reservation while PENDING and stores the gateway id', async () => {
    const before = await stockOf(seedProducts[1].id);
    const tx = await newTx(seedProducts[1].id, 1, 'ref-pending');
    const updated = (
      await txRepo.updateStatus(tx.id, 'PENDING', 'gw-0')
    )._unsafeUnwrap();
    expect(updated).toMatchObject({
      status: 'PENDING',
      gatewayTransactionId: 'gw-0',
    });
    expect(await stockOf(seedProducts[1].id)).toBe(before - 1);
  });
  it.each(['DECLINED', 'VOIDED', 'ERROR'] as const)(
    '%s releases the reserved stock exactly once and is final',
    async (status) => {
      const before = await stockOf(seedProducts[1].id);
      const tx = await newTx(seedProducts[1].id, 2, `ref-${status}`);
      expect(
        (await txRepo.updateStatus(tx.id, status, 'gw-1'))._unsafeUnwrap(),
      ).toMatchObject({ status, gatewayTransactionId: 'gw-1' });
      expect(await stockOf(seedProducts[1].id)).toBe(before);
      // a second change never overwrites a final status nor releases again
      expect(
        (await txRepo.updateStatus(tx.id, 'ERROR'))._unsafeUnwrap().status,
      ).toBe(status);
      expect(
        (
          await txRepo.updateStatus(
            tx.id,
            status === 'VOIDED' ? 'DECLINED' : 'VOIDED',
            'gw-2',
          )
        )._unsafeUnwrap(),
      ).toMatchObject({ status, gatewayTransactionId: 'gw-1' });
      expect(await stockOf(seedProducts[1].id)).toBe(before);
    },
  );
  it('approve confirms the delivery without touching stock (idempotent)', async () => {
    const tx = await newTx(seedProducts[2].id, 2, 'ref-approve');
    const reserved = await stockOf(seedProducts[2].id);
    expect((await txRepo.approve(tx.id))._unsafeUnwrap().status).toBe(
      'APPROVED',
    );
    expect((await txRepo.approve(tx.id))._unsafeUnwrap().status).toBe(
      'APPROVED',
    );
    expect(await stockOf(seedProducts[2].id)).toBe(reserved);
    const row = (
      await db
        .select()
        .from(deliveries)
        .where(eq(deliveries.transactionId, tx.id))
    )[0];
    expect(row?.status).toBe('CONFIRMED');
  });
  it('approve stores the gateway id when it was not known yet', async () => {
    const tx = await newTx(seedProducts[1].id, 1, 'ref-approve-gw');
    expect(
      (await txRepo.approve(tx.id, 'gw-77'))._unsafeUnwrap(),
    ).toMatchObject({ status: 'APPROVED', gatewayTransactionId: 'gw-77' });
    // already final: nothing changes
    expect(
      (await txRepo.approve(tx.id, 'gw-88'))._unsafeUnwrap()
        .gatewayTransactionId,
    ).toBe('gw-77');
  });
  it('approve is a no-op on a non-PENDING transaction (stock stays released)', async () => {
    const before = await stockOf(seedProducts[1].id);
    const tx = await newTx(seedProducts[1].id, 1, 'ref-declined');
    await txRepo.updateStatus(tx.id, 'DECLINED');
    expect((await txRepo.approve(tx.id))._unsafeUnwrap().status).toBe(
      'DECLINED',
    );
    expect(await stockOf(seedProducts[1].id)).toBe(before);
  });
  it('concurrent creates for the last unit: exactly one reserves it', async () => {
    const productId = seedProducts[3].id;
    const stock = await stockOf(productId);
    const customer = (
      await customerRepo.upsertByEmail({
        email: 'a@b.co',
        fullName: 'Ana',
        phone: '300',
      })
    )._unsafeUnwrap();
    const attempt = (reference: string) =>
      txRepo.create(
        {
          reference,
          productId,
          customerId: customer.id,
          quantity: stock,
          subtotalInPesos: 1,
          baseFeeInPesos: 1,
          deliveryFeeInPesos: 1,
          totalInPesos: 3,
        },
        delivery,
      );
    const results = await Promise.all([attempt('race-1'), attempt('race-2')]);
    expect(results.filter((r) => r.isOk())).toHaveLength(1);
    expect(results.find((r) => r.isErr())?._unsafeUnwrapErr().type).toBe(
      'OUT_OF_STOCK',
    );
    expect(await stockOf(productId)).toBe(0);
  });
  it('the database refuses negative stock', async () => {
    await expect(
      db
        .update(products)
        .set({ stock: -1 })
        .where(eq(products.id, seedProducts[1].id)),
    ).rejects.toBeDefined();
  });
  it('the database refuses states the domain does not know', async () => {
    const tx = await newTx(seedProducts[1].id, 1, 'ref-bad-status');
    await expect(
      db
        .update(transactions)
        .set({ status: 'BOGUS' as never })
        .where(eq(transactions.id, tx.id)),
    ).rejects.toBeDefined();
    await expect(
      db
        .update(deliveries)
        .set({ status: 'SHIPPED' })
        .where(eq(deliveries.transactionId, tx.id)),
    ).rejects.toBeDefined();
  });
  it('rejects duplicate references and does not keep the reservation', async () => {
    await newTx(seedProducts[1].id, 1, 'ref-dup');
    const before = await stockOf(seedProducts[1].id);
    await expect(newTx(seedProducts[1].id, 1, 'ref-dup')).rejects.toBeDefined();
    expect(await stockOf(seedProducts[1].id)).toBe(before);
  });
});

describe('DeliveryRepository', () => {
  it('finds a delivery and returns NOT_FOUND otherwise', async () => {
    const tx = await newTx(seedProducts[1].id, 1, 'ref-delivery');
    const id = (
      await db
        .select()
        .from(deliveries)
        .where(eq(deliveries.transactionId, tx.id))
    )[0]!.id;
    expect((await deliveryRepo.findById(id))._unsafeUnwrap().city).toBe(
      'Bogota',
    );
    expect((await deliveryRepo.findById(MISSING))._unsafeUnwrapErr().type).toBe(
      'NOT_FOUND',
    );
  });
});
