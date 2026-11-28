import { okAsync } from 'neverthrow';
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
 * reads first resolve the stale PENDING ones. If that fails the read still answers.
 */
export class GetProducts {
  constructor(
    private readonly products: ProductRepository,
    private readonly resolveStale: ResolveStalePending,
  ) {}
  execute(): Res<Product[]> {
    return this.resolveStale
      .execute()
      .orElse(() => okAsync(0))
      .andThen(() => this.products.findAll());
  }
}

export class GetProduct {
  constructor(
    private readonly products: ProductRepository,
    private readonly resolveStale: ResolveStalePending,
  ) {}
  execute(id: string): Res<Product> {
    return this.resolveStale
      .execute()
      .orElse(() => okAsync(0))
      .andThen(() => this.products.findById(id));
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
