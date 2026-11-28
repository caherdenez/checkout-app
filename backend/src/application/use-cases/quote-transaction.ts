import { Result } from 'neverthrow';
import { calculateAmounts, ensureStock, type Fees } from '../../domain/pricing';
import type { ProductRepository, Res } from '../ports';
import {
  UUID,
  matching,
  quantity,
  type Check,
} from './create-transaction.command';

export interface QuoteRequest {
  productId: string;
  quantity: number;
}

export interface Quote {
  productId: string;
  quantity: number;
  unitPriceInPesos: number;
  subtotalInPesos: number;
  baseFeeInPesos: number;
  deliveryFeeInPesos: number;
  totalInPesos: number;
}

const validate = (r: QuoteRequest): Check<QuoteRequest> =>
  Result.combine([
    matching(r.productId, 'productId', UUID, 'productId must be a UUID'),
    quantity(r.quantity),
  ]).map(([productId, qty]) => ({ productId, quantity: qty }));

/**
 * What a purchase would cost, computed by the same rules (and the same fees) the payment will use,
 * so the summary the customer confirms is exactly what gets charged. Read only: reserves nothing.
 */
export class QuoteTransaction {
  constructor(
    private readonly products: ProductRepository,
    private readonly fees: Fees,
  ) {}

  execute(request: QuoteRequest): Res<Quote> {
    return validate(request).asyncAndThen((valid) =>
      this.products
        .findById(valid.productId)
        .andThen((product) => ensureStock(product, valid.quantity))
        .map((product) => ({
          productId: product.id,
          quantity: valid.quantity,
          unitPriceInPesos: product.priceInPesos,
          ...calculateAmounts(product.priceInPesos, valid.quantity, this.fees),
        })),
    );
  }
}
