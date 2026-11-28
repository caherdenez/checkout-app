import {
  FakeCustomers,
  FakeDeliveries,
  FakeGateway,
  FakeProducts,
  World,
} from '../../../test/fakes/in-memory';
import {
  GetCustomer,
  GetDelivery,
  GetPaymentTerms,
  GetProduct,
  GetProducts,
} from './queries';

const world = new World();
world.products.set('p1', {
  id: 'p1',
  name: 'n',
  description: 'd',
  priceInPesos: 1,
  stock: 1,
  imageUrl: 'u',
});
world.customers.set('c1', {
  id: 'c1',
  email: 'a@b.co',
  fullName: 'Ana',
  phone: '300',
});
world.deliveries.set('d1', {
  id: 'd1',
  transactionId: 't1',
  address: 'a',
  city: 'c',
  region: 'r',
  postalCode: '1',
  status: 'PENDING',
});

describe('query use cases', () => {
  it('GetProducts and GetProduct', async () => {
    expect(
      (
        await new GetProducts(new FakeProducts(world)).execute()
      )._unsafeUnwrap(),
    ).toHaveLength(1);
    expect(
      (
        await new GetProduct(new FakeProducts(world)).execute('p1')
      )._unsafeUnwrap().id,
    ).toBe('p1');
    expect(
      (
        await new GetProduct(new FakeProducts(world)).execute('x')
      )._unsafeUnwrapErr().type,
    ).toBe('NOT_FOUND');
  });
  it('GetCustomer', async () => {
    expect(
      (
        await new GetCustomer(new FakeCustomers(world)).execute('c1')
      )._unsafeUnwrap().email,
    ).toBe('a@b.co');
    expect(
      (
        await new GetCustomer(new FakeCustomers(world)).execute('x')
      )._unsafeUnwrapErr().type,
    ).toBe('NOT_FOUND');
  });
  it('GetDelivery', async () => {
    expect(
      (
        await new GetDelivery(new FakeDeliveries(world)).execute('d1')
      )._unsafeUnwrap().id,
    ).toBe('d1');
    expect(
      (
        await new GetDelivery(new FakeDeliveries(world)).execute('x')
      )._unsafeUnwrapErr().type,
    ).toBe('NOT_FOUND');
  });
  it('GetPaymentTerms returns both contracts to show the customer', async () => {
    const terms = (
      await new GetPaymentTerms(new FakeGateway()).execute()
    )._unsafeUnwrap();
    expect(terms.terms.permalink).toBe('https://terms.test/a');
    expect(terms.personalDataAuth.permalink).toBe('https://terms.test/b');
  });
});
