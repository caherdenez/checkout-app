import { configureStore } from '@reduxjs/toolkit';
import { api } from './api';

const json = (body: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    }),
  );

const makeStore = () =>
  configureStore({
    reducer: { [api.reducerPath]: api.reducer },
    middleware: (g) => g().concat(api.middleware),
  });
const lastRequest = () => (fetch as jest.Mock).mock.calls.at(-1)![0] as Request;

beforeEach(() => {
  globalThis.fetch = jest.fn(() =>
    json({ ok: true }),
  ) as unknown as typeof fetch;
});

describe('API client', () => {
  it('reads the catalog and one product from the backend', async () => {
    const store = makeStore();
    await store.dispatch(api.endpoints.getProducts.initiate());
    expect(lastRequest().url).toBe('http://api.test/products');
    await store.dispatch(api.endpoints.getProduct.initiate('p1'));
    expect(lastRequest().url).toBe('http://api.test/products/p1');
  });

  it('asks for the quote with the product and quantity', async () => {
    await makeStore().dispatch(
      api.endpoints.getQuote.initiate({ productId: 'p1', quantity: 2 }),
    );
    expect(new URL(lastRequest().url).searchParams.toString()).toBe(
      'productId=p1&quantity=2',
    );
    expect(new URL(lastRequest().url).pathname).toBe('/quote');
  });

  it('never caches the acceptance terms (their tokens expire)', async () => {
    const store = makeStore();
    const sub = store.dispatch(api.endpoints.getPaymentTerms.initiate());
    await sub;
    sub.unsubscribe();
    await new Promise((r) => setTimeout(r, 10));
    expect(
      api.endpoints.getPaymentTerms.select()(store.getState()).data,
    ).toBeUndefined();
  });

  it('creates a payment with a POST body', async () => {
    const body = { idempotencyKey: 'k' } as never;
    await makeStore().dispatch(api.endpoints.createTransaction.initiate(body));
    const request = lastRequest();
    expect(request.method).toBe('POST');
    expect(request.url).toBe('http://api.test/transactions');
    expect(await request.clone().json()).toEqual({ idempotencyKey: 'k' });
  });

  it('syncs a transaction with a POST carrying the access key in the x-access-key header', async () => {
    await makeStore().dispatch(
      api.endpoints.syncTransaction.initiate({
        id: 't1',
        accessKey: 'secret-key',
      }),
    );
    expect(lastRequest().method).toBe('POST');
    expect(lastRequest().url).toBe('http://api.test/transactions/t1/sync');
    expect(lastRequest().headers.get('x-access-key')).toBe('secret-key');
  });

  it('surfaces an API error with its status', async () => {
    globalThis.fetch = jest.fn(() =>
      json({ message: 'Not found' }, 404),
    ) as unknown as typeof fetch;
    const result = await makeStore().dispatch(
      api.endpoints.getProduct.initiate('nope'),
    );
    expect(result.error).toMatchObject({ status: 404 });
  });
});
