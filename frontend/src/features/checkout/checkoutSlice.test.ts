import reducer, {
  backToForm,
  emptyCustomer,
  initialState,
  paymentCreated,
  resetCheckout,
  saveForm,
  startCheckout,
} from './checkoutSlice';

const customer = {
  email: 'ana@example.com',
  fullName: 'Ana Perez',
  phone: '3001234567',
};
const delivery = {
  address: 'Calle 1 # 2-3',
  city: 'Bogota',
  region: 'Cundinamarca',
  postalCode: '110111',
};

describe('checkout slice', () => {
  it('starts on the product page with nothing chosen', () => {
    expect(reducer(undefined, { type: 'unknown' })).toEqual(initialState);
    expect(initialState.step).toBe('product');
  });

  it('starting a checkout opens the card step with a fresh idempotency key', () => {
    const a = reducer(initialState, startCheckout('p1', 2));
    const b = reducer(initialState, startCheckout('p1', 2));
    expect(a).toMatchObject({ step: 'form', productId: 'p1', quantity: 2 });
    expect(a.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(a.idempotencyKey).not.toBe(b.idempotencyKey); // a new attempt is a new purchase
  });

  it('starting again forgets the previous transaction and its access key', () => {
    const paid = reducer(
      initialState,
      paymentCreated({ transactionId: 't1', accessKey: 'k' }),
    );
    const next = reducer(paid, startCheckout('p1', 1));
    expect(next).toMatchObject({ transactionId: null, accessKey: null });
  });

  it('saving the form moves to the summary and keeps the data', () => {
    const state = reducer(
      reducer(initialState, startCheckout('p1', 1)),
      saveForm({ customer, delivery }),
    );
    expect(state).toMatchObject({ step: 'summary', customer, delivery });
  });

  it('can go back from the summary to the form without losing the data', () => {
    const summary = reducer(
      reducer(initialState, startCheckout('p1', 1)),
      saveForm({ customer, delivery }),
    );
    expect(reducer(summary, backToForm())).toMatchObject({
      step: 'form',
      customer,
      delivery,
    });
  });

  it('a created payment moves to the final status and remembers how to read it', () => {
    expect(
      reducer(
        initialState,
        paymentCreated({ transactionId: 't1', accessKey: 'k' }),
      ),
    ).toMatchObject({
      step: 'status',
      transactionId: 't1',
      accessKey: 'k',
    });
  });

  it('reset returns to the product page and forgets personal data', () => {
    const dirty = reducer(
      reducer(initialState, startCheckout('p1', 3)),
      saveForm({ customer, delivery }),
    );
    const clean = reducer(dirty, resetCheckout());
    expect(clean).toEqual(initialState);
    expect(clean.customer).toEqual(emptyCustomer);
  });
});
