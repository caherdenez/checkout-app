import { eq } from 'drizzle-orm';
import { openTestDb } from '../../../test/test-db';
import type { Db } from './database';
import { DrizzleCustomerRepository } from './customer.repository';
import { DrizzleDeliveryRepository } from './delivery.repository';
import { DrizzleProductRepository } from './product.repository';
import { products } from './schema';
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

describe('TransactionRepository', () => {
  it('creates a PENDING transaction with its delivery', async () => {
    const tx = await newTx(seedProducts[1].id, 1, 'ref-create');
    expect(tx.status).toBe('PENDING');
    expect((await txRepo.findById(tx.id))._unsafeUnwrap().reference).toBe(
      'ref-create',
    );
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
  it('updates status and gateway id', async () => {
    const tx = await newTx(seedProducts[1].id, 1, 'ref-status');
    const updated = (
      await txRepo.updateStatus(tx.id, 'DECLINED', 'gw-1')
    )._unsafeUnwrap();
    expect(updated).toMatchObject({
      status: 'DECLINED',
      gatewayTransactionId: 'gw-1',
    });
    expect(
      (await txRepo.updateStatus(tx.id, 'VOIDED'))._unsafeUnwrap()
        .gatewayTransactionId,
    ).toBe('gw-1');
  });
  it('approve decrements stock once and confirms the delivery (idempotent)', async () => {
    const tx = await newTx(seedProducts[2].id, 2, 'ref-approve');
    expect((await txRepo.approve(tx.id))._unsafeUnwrap().status).toBe(
      'APPROVED',
    );
    expect((await txRepo.approve(tx.id))._unsafeUnwrap().status).toBe(
      'APPROVED',
    );
    expect(
      (await productRepo.findById(seedProducts[2].id))._unsafeUnwrap().stock,
    ).toBe(seedProducts[2].stock - 2);
  });
  it('approve fails with OUT_OF_STOCK and leaves everything untouched', async () => {
    const tx = await newTx(
      seedProducts[3].id,
      seedProducts[3].stock + 1,
      'ref-oos',
    );
    expect((await txRepo.approve(tx.id))._unsafeUnwrapErr()).toEqual({
      type: 'OUT_OF_STOCK',
      productId: seedProducts[3].id,
    });
    expect((await txRepo.findById(tx.id))._unsafeUnwrap().status).toBe(
      'PENDING',
    );
    expect(
      (await productRepo.findById(seedProducts[3].id))._unsafeUnwrap().stock,
    ).toBe(seedProducts[3].stock);
  });
  it('approve is a no-op on a non-PENDING transaction (no stock change)', async () => {
    const tx = await newTx(seedProducts[1].id, 1, 'ref-declined');
    await txRepo.updateStatus(tx.id, 'DECLINED');
    const before = (
      await productRepo.findById(seedProducts[1].id)
    )._unsafeUnwrap().stock;
    expect((await txRepo.approve(tx.id))._unsafeUnwrap().status).toBe(
      'DECLINED',
    );
    expect(
      (await productRepo.findById(seedProducts[1].id))._unsafeUnwrap().stock,
    ).toBe(before);
  });
  it('the database refuses negative stock', async () => {
    await expect(
      db
        .update(products)
        .set({ stock: -1 })
        .where(eq(products.id, seedProducts[1].id)),
    ).rejects.toBeDefined();
  });
  it('rejects duplicate references', async () => {
    await newTx(seedProducts[1].id, 1, 'ref-dup');
    await expect(newTx(seedProducts[1].id, 1, 'ref-dup')).rejects.toBeDefined();
  });
});

describe('DeliveryRepository', () => {
  it('finds a delivery and returns NOT_FOUND otherwise', async () => {
    const tx = await newTx(seedProducts[1].id, 1, 'ref-delivery');
    const id = (await db.query.deliveries.findFirst({
      where: (d, { eq }) => eq(d.transactionId, tx.id),
    }))!.id;
    expect((await deliveryRepo.findById(id))._unsafeUnwrap().city).toBe(
      'Bogota',
    );
    expect((await deliveryRepo.findById(MISSING))._unsafeUnwrapErr().type).toBe(
      'NOT_FOUND',
    );
  });
});
