import { FakeProducts, World } from '../../../test/fakes/in-memory';
import { QuoteTransaction } from './quote-transaction';

const PRODUCT = '11111111-1111-4111-8111-111111111111';

const setup = () => {
  const world = new World();
  world.products.set(PRODUCT, {
    id: PRODUCT,
    name: 'K',
    description: 'd',
    priceInPesos: 100_000,
    stock: 5,
    imageUrl: 'u',
  });
  return {
    world,
    quote: new QuoteTransaction(new FakeProducts(world), {
      baseFeeInPesos: 3_000,
      deliveryFeeInPesos: 8_000,
    }),
  };
};

describe('QuoteTransaction', () => {
  it('prices a purchase with the product, the base fee and the delivery fee', async () => {
    const { quote } = setup();
    expect(
      (
        await quote.execute({ productId: PRODUCT, quantity: 2 })
      )._unsafeUnwrap(),
    ).toEqual({
      productId: PRODUCT,
      quantity: 2,
      unitPriceInPesos: 100_000,
      subtotalInPesos: 200_000,
      baseFeeInPesos: 3_000,
      deliveryFeeInPesos: 8_000,
      totalInPesos: 211_000,
    });
  });

  it('is read only: the stock is untouched', async () => {
    const { quote, world } = setup();
    await quote.execute({ productId: PRODUCT, quantity: 2 });
    expect(world.products.get(PRODUCT)!.stock).toBe(5);
  });

  it.each([
    [
      'a malformed product id',
      { productId: 'nope', quantity: 1 },
      'VALIDATION',
    ],
    ['a zero quantity', { productId: PRODUCT, quantity: 0 }, 'VALIDATION'],
    [
      'a fractional quantity',
      { productId: PRODUCT, quantity: 1.5 },
      'VALIDATION',
    ],
    [
      'more than the stock',
      { productId: PRODUCT, quantity: 6 },
      'OUT_OF_STOCK',
    ],
    [
      'an unknown product',
      { productId: '33333333-3333-4333-8333-333333333333', quantity: 1 },
      'NOT_FOUND',
    ],
  ])('rejects %s', async (_name, request, type) => {
    const { quote } = setup();
    expect((await quote.execute(request))._unsafeUnwrapErr().type).toBe(type);
  });
});
