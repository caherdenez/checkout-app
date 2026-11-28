import { DomainError } from './errors';
import { isFinalStatus, type Product } from './entities';
import { calculateAmounts, ensureStock } from './pricing';

const product: Product = {
  id: 'p1',
  name: 'n',
  description: 'd',
  priceInPesos: 1000,
  stock: 3,
  imageUrl: 'u',
};

describe('DomainError', () => {
  it('builds each variant', () => {
    expect(DomainError.validation('x')).toEqual({
      type: 'VALIDATION',
      message: 'x',
    });
    expect(DomainError.notFound('Product', '1')).toEqual({
      type: 'NOT_FOUND',
      entity: 'Product',
      id: '1',
    });
    expect(DomainError.conflict('c')).toEqual({
      type: 'CONFLICT',
      message: 'c',
    });
    expect(DomainError.outOfStock('p')).toEqual({
      type: 'OUT_OF_STOCK',
      productId: 'p',
    });
    expect(DomainError.gateway('g')).toEqual({
      type: 'GATEWAY_ERROR',
      message: 'g',
      ambiguous: false,
    });
    expect(DomainError.gateway('g', true)).toMatchObject({ ambiguous: true });
    expect(DomainError.persistence()).toEqual({ type: 'PERSISTENCE_ERROR' });
  });
});

describe('isFinalStatus', () => {
  it('only PENDING is not final', () => {
    expect(isFinalStatus('PENDING')).toBe(false);
    for (const s of ['APPROVED', 'DECLINED', 'VOIDED', 'ERROR'] as const)
      expect(isFinalStatus(s)).toBe(true);
  });
});

describe('ensureStock', () => {
  it('accepts quantity within stock', () => {
    expect(ensureStock(product, 3)._unsafeUnwrap()).toBe(product);
  });
  it('rejects quantity above stock', () => {
    expect(ensureStock(product, 4)._unsafeUnwrapErr()).toEqual({
      type: 'OUT_OF_STOCK',
      productId: 'p1',
    });
  });
  it.each([0, -1, 1.5, NaN])('rejects invalid quantity %s', (q) => {
    expect(ensureStock(product, q)._unsafeUnwrapErr().type).toBe('VALIDATION');
  });
});

describe('calculateAmounts', () => {
  it('adds base fee and delivery fee to the subtotal', () => {
    expect(
      calculateAmounts(1000, 2, {
        baseFeeInPesos: 300,
        deliveryFeeInPesos: 500,
      }),
    ).toEqual({
      subtotalInPesos: 2000,
      baseFeeInPesos: 300,
      deliveryFeeInPesos: 500,
      totalInPesos: 2800,
    });
  });
});
