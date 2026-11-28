import { err, ok, type Result } from 'neverthrow';
import { DomainError } from './errors';
import type { Amounts, Product } from './entities';

export interface Fees {
  baseFeeInCents: number;
  deliveryFeeInCents: number;
}

const isPositiveInt = (n: number) => Number.isInteger(n) && n > 0;

export const ensureStock = (
  product: Product,
  quantity: number,
): Result<Product, DomainError> => {
  if (!isPositiveInt(quantity))
    return err(DomainError.validation('quantity must be a positive integer'));
  return product.stock >= quantity
    ? ok(product)
    : err(DomainError.outOfStock(product.id));
};

export const calculateAmounts = (
  unitPriceInCents: number,
  quantity: number,
  fees: Fees,
): Amounts => {
  const subtotalInCents = unitPriceInCents * quantity;
  return {
    subtotalInCents,
    baseFeeInCents: fees.baseFeeInCents,
    deliveryFeeInCents: fees.deliveryFeeInCents,
    totalInCents:
      subtotalInCents + fees.baseFeeInCents + fees.deliveryFeeInCents,
  };
};
