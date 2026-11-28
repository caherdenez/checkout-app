import { err, ok, type Result } from 'neverthrow';
import { DomainError } from './errors';
import type { Amounts, Product } from './entities';

export interface Fees {
  baseFeeInPesos: number;
  deliveryFeeInPesos: number;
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
  unitPriceInPesos: number,
  quantity: number,
  fees: Fees,
): Amounts => {
  const subtotalInPesos = unitPriceInPesos * quantity;
  return {
    subtotalInPesos,
    baseFeeInPesos: fees.baseFeeInPesos,
    deliveryFeeInPesos: fees.deliveryFeeInPesos,
    totalInPesos:
      subtotalInPesos + fees.baseFeeInPesos + fees.deliveryFeeInPesos,
  };
};
