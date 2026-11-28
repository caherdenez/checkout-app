import { randomUUID } from 'node:crypto';
import { errAsync, okAsync } from 'neverthrow';
import type {
  CustomerRepository,
  DeliveryRepository,
  GatewayTransaction,
  PaymentGateway,
  ProductRepository,
  Res,
  TransactionRepository,
} from '../../src/application/ports';
import type {
  AcceptanceTerms,
  Customer,
  Delivery,
  Product,
  Transaction,
  TransactionStatus,
} from '../../src/domain/entities';
import { DomainError } from '../../src/domain/errors';

/** Shared in-memory state, so fakes behave like one database (reservation, release...). */
export class World {
  products = new Map<string, Product>();
  customers = new Map<string, Customer>();
  transactions = new Map<string, Transaction>();
  deliveries = new Map<string, Delivery>();
}

const found = <T>(entity: string, id: string, value: T | undefined): Res<T> =>
  value ? okAsync(value) : errAsync(DomainError.notFound(entity, id));

export class FakeProducts implements ProductRepository {
  constructor(private readonly w: World) {}
  findAll() {
    return okAsync([...this.w.products.values()]);
  }
  findById(id: string) {
    return found('Product', id, this.w.products.get(id));
  }
}

export class FakeCustomers implements CustomerRepository {
  constructor(private readonly w: World) {}
  findById(id: string) {
    return found('Customer', id, this.w.customers.get(id));
  }
}

export class FakeDeliveries implements DeliveryRepository {
  constructor(private readonly w: World) {}
  findById(id: string) {
    return found('Delivery', id, this.w.deliveries.get(id));
  }
}

const RELEASING: TransactionStatus[] = ['DECLINED', 'VOIDED', 'ERROR'];

export class FakeTransactions implements TransactionRepository {
  /** Set to make updateStatus fail, to simulate the database going away mid-flow. */
  failUpdateStatus = false;
  constructor(private readonly w: World) {}

  create(
    data: Parameters<TransactionRepository['create']>[0],
    customer: Parameters<TransactionRepository['create']>[1],
    delivery: Parameters<TransactionRepository['create']>[2],
  ) {
    const product = this.w.products.get(data.productId);
    if (!product)
      return errAsync(DomainError.notFound('Product', data.productId));
    if (product.stock < data.quantity)
      return errAsync(DomainError.outOfStock(product.id));
    if (
      [...this.w.transactions.values()].some(
        (t) => t.reference === data.reference,
      )
    ) {
      return errAsync(DomainError.persistence());
    }
    product.stock -= data.quantity; // reservation
    // the customer is stored only now that the purchase can no longer fail
    const known = [...this.w.customers.values()].find(
      (c) => c.email === customer.email,
    );
    const stored: Customer = { ...customer, id: known?.id ?? randomUUID() };
    this.w.customers.set(stored.id, stored);
    const now = new Date();
    const tx: Transaction = {
      ...data,
      customerId: stored.id,
      id: randomUUID(),
      status: 'PENDING',
      gatewayTransactionId: null,
      syncAttempts: 0,
      lastSyncAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.w.transactions.set(tx.id, tx);
    const d: Delivery = {
      ...delivery,
      id: tx.id,
      transactionId: tx.id,
      status: 'PENDING',
    };
    this.w.deliveries.set(d.id, d);
    return okAsync({ ...tx });
  }
  findById(id: string) {
    const tx = this.w.transactions.get(id);
    return found('Transaction', id, tx && { ...tx });
  }
  findByReference(reference: string) {
    const tx = [...this.w.transactions.values()].find(
      (t) => t.reference === reference,
    );
    return okAsync(tx ? { ...tx } : null);
  }
  updateStatus(
    id: string,
    status: Exclude<TransactionStatus, 'APPROVED'>,
    gatewayTransactionId?: string,
  ) {
    if (this.failUpdateStatus) return errAsync(DomainError.persistence());
    const tx = this.w.transactions.get(id);
    if (!tx) return errAsync(DomainError.notFound('Transaction', id));
    if (tx.status !== 'PENDING') return okAsync({ ...tx });
    tx.status = status;
    if (gatewayTransactionId) tx.gatewayTransactionId = gatewayTransactionId;
    if (RELEASING.includes(status))
      this.w.products.get(tx.productId)!.stock += tx.quantity;
    return okAsync({ ...tx });
  }
  registerSyncAttempt(id: string, now: Date, minIntervalMs: number) {
    const tx = this.w.transactions.get(id);
    if (!tx) return errAsync(DomainError.notFound('Transaction', id));
    const due =
      tx.lastSyncAt === null ||
      now.getTime() - tx.lastSyncAt.getTime() >= minIntervalMs;
    if (tx.status === 'PENDING' && due) {
      tx.syncAttempts += 1;
      tx.lastSyncAt = now;
    }
    return okAsync({ ...tx });
  }
  findStalePending(olderThan: Date, limit: number) {
    return okAsync(
      [...this.w.transactions.values()]
        .filter((t) => t.status === 'PENDING' && t.createdAt < olderThan)
        .slice(0, limit)
        .map((t) => ({ ...t })),
    );
  }
  approve(id: string, gatewayTransactionId?: string) {
    const tx = this.w.transactions.get(id);
    if (!tx) return errAsync(DomainError.notFound('Transaction', id));
    if (tx.status === 'PENDING') {
      tx.status = 'APPROVED';
      if (gatewayTransactionId) tx.gatewayTransactionId = gatewayTransactionId;
    }
    return okAsync({ ...tx });
  }
}

/** Scriptable gateway: set the fields before calling the use case, inspect `calls` after. */
export class FakeGateway implements PaymentGateway {
  calls: string[] = [];
  terms: Res<AcceptanceTerms> = okAsync({
    terms: { token: 'acc_token', permalink: 'https://terms.test/a' },
    personalDataAuth: { token: 'pda_token', permalink: 'https://terms.test/b' },
  });
  create: (input: {
    reference: string;
    amountInPesos: number;
  }) => Res<GatewayTransaction> = (i) =>
    okAsync({
      gatewayTransactionId: 'gw-1',
      reference: i.reference,
      status: 'PENDING',
      amountInPesos: i.amountInPesos,
      currency: 'COP',
    });
  get: (id: string) => Res<GatewayTransaction> = () =>
    errAsync(DomainError.gateway('not scripted'));
  find: (reference: string) => Res<GatewayTransaction | null> = () =>
    okAsync(null);

  getAcceptance() {
    this.calls.push('acceptance');
    return this.terms;
  }
  createTransaction(input: Parameters<PaymentGateway['createTransaction']>[0]) {
    this.calls.push('create');
    return this.create(input);
  }
  getTransaction(id: string) {
    this.calls.push('get');
    return this.get(id);
  }
  findByReference(reference: string) {
    this.calls.push('find');
    return this.find(reference);
  }
}
