import { errAsync, okAsync } from 'neverthrow';
import { DomainError } from '../../domain/errors';
import { UUID } from './create-transaction.command';
import type {
  CustomerRepository,
  DeliveryRepository,
  PaymentGateway,
  ProductRepository,
  Res,
  TransactionRepository,
} from '../ports';
import type {
  AcceptanceTerms,
  Customer,
  Delivery,
  Product,
  Transaction,
} from '../../domain/entities';
import type { ResolveStalePending } from './resolve-stale-pending';

/** Query use cases: thin on purpose, they only depend on a port. */
/**
 * Stock shown to customers must not include reservations that will never be paid, so both product
 * reads first kick off the reconciliation of stale PENDING ones. It runs in the background: a read
 * only reads, and never waits for the payment gateway.
 */
type StaleResolver = Pick<ResolveStalePending, 'trigger'>;

export class GetProducts {
  constructor(
    private readonly products: ProductRepository,
    private readonly resolveStale: StaleResolver,
  ) {}
  execute(): Res<Product[]> {
    this.resolveStale.trigger();
    return this.products.findAll();
  }
}

export class GetProduct {
  constructor(
    private readonly products: ProductRepository,
    private readonly resolveStale: StaleResolver,
  ) {}
  execute(id: string): Res<Product> {
    this.resolveStale.trigger();
    return this.products.findById(id);
  }
}

/**
 * Customer and delivery data are personal: they are only returned to whoever holds the access key
 * of the purchase they belong to. Anything else answers NOT_FOUND, exactly like a missing record.
 */
export class GetCustomer {
  constructor(
    private readonly customers: CustomerRepository,
    private readonly transactions: TransactionRepository,
  ) {}
  execute(customerId: string, grantedTransactionId: string): Res<Customer> {
    return this.transactions
      .findById(grantedTransactionId)
      .andThen((tx) =>
        tx.customerId === customerId
          ? this.customers.findById(customerId)
          : errAsync(DomainError.notFound('Customer', customerId)),
      );
  }
}

/** Pure read of a purchase: it never asks the gateway nor changes anything (that is SyncTransactionStatus). */
export class GetTransaction {
  constructor(private readonly transactions: TransactionRepository) {}
  execute(id: string): Res<Transaction> {
    return this.transactions.findById(id);
  }
}

/**
 * Finds the purchase a client started but never saw the answer of (lost response, refresh). The
 * idempotency key is a random UUID only that client knows, so it works as proof of ownership.
 */
export class RecoverTransaction {
  constructor(private readonly transactions: TransactionRepository) {}
  execute(idempotencyKey: string): Res<Transaction> {
    return UUID.test(idempotencyKey)
      ? this.transactions
          .findByReference(idempotencyKey)
          .andThen((tx) =>
            tx
              ? okAsync(tx)
              : errAsync(DomainError.notFound('Transaction', '')),
          )
      : errAsync(DomainError.notFound('Transaction', ''));
  }
}

export class GetDelivery {
  constructor(private readonly deliveries: DeliveryRepository) {}
  execute(deliveryId: string, grantedTransactionId: string): Res<Delivery> {
    return this.deliveries
      .findById(deliveryId)
      .andThen((delivery) =>
        delivery.transactionId === grantedTransactionId
          ? okAsync(delivery)
          : errAsync(DomainError.notFound('Delivery', deliveryId)),
      );
  }
}

/** The two contracts (tokens + texts) the customer must accept before paying. */
export class GetPaymentTerms {
  constructor(private readonly gateway: PaymentGateway) {}
  execute(): Res<AcceptanceTerms> {
    return this.gateway.getAcceptance();
  }
}
