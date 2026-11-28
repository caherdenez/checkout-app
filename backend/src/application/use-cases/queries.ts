import type {
  CustomerRepository,
  DeliveryRepository,
  PaymentGateway,
  ProductRepository,
  Res,
} from '../ports';
import type {
  AcceptanceTerms,
  Customer,
  Delivery,
  Product,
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

export class GetCustomer {
  constructor(private readonly customers: CustomerRepository) {}
  execute(id: string): Res<Customer> {
    return this.customers.findById(id);
  }
}

export class GetDelivery {
  constructor(private readonly deliveries: DeliveryRepository) {}
  execute(id: string): Res<Delivery> {
    return this.deliveries.findById(id);
  }
}

/** The two contracts (tokens + texts) the customer must accept before paying. */
export class GetPaymentTerms {
  constructor(private readonly gateway: PaymentGateway) {}
  execute(): Res<AcceptanceTerms> {
    return this.gateway.getAcceptance();
  }
}
