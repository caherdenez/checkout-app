import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { persistStore, type Persistor } from 'redux-persist';
import { PersistGate } from 'redux-persist/integration/react';
import App from './App';
import { createAppStore } from './app/store';
import {
  paymentCreated,
  saveForm,
  startCheckout,
} from './features/checkout/checkoutSlice';
import { mockApi, product } from './test/utils';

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
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const routes = (
  recover: () => Response = () => json({ message: 'none' }, 404),
) =>
  mockApi({
    'GET /transactions/recover': () => recover(),
    'GET /products': [product()],
    'GET /quote': {
      productId: product().id,
      quantity: 2,
      unitPriceInPesos: 329000,
      subtotalInPesos: 658000,
      baseFeeInPesos: 3000,
      deliveryFeeInPesos: 8000,
      totalInPesos: 669000,
    },
    'GET /payment/terms': {
      terms: { token: 'a', permalink: 'https://t.test/a' },
      personalDataAuth: { token: 'b', permalink: 'https://t.test/b' },
    },
    'POST /transactions/tx-1/sync': () =>
      json({
        id: 'tx-1',
        reference: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        status: 'PENDING',
        productId: product().id,
        customerId: 'c1',
        quantity: 2,
        subtotalInPesos: 658000,
        baseFeeInPesos: 3000,
        deliveryFeeInPesos: 8000,
        totalInPesos: 669000,
        createdAt: '2026-11-29T12:00:00Z',
        updatedAt: '2026-11-29T12:00:00Z',
      }),
  });

const boot = (store: ReturnType<typeof createAppStore>) =>
  new Promise<Persistor>((resolve) => {
    const persistor = persistStore(store, null, () => resolve(persistor));
  });

/** The user does something, then the page is reloaded: a brand new store reads what was saved. */
async function reload(act: (store: ReturnType<typeof createAppStore>) => void) {
  sessionStorage.clear();
  const before = createAppStore();
  const persistor = await boot(before);
  act(before);
  await persistor.flush();

  const after = createAppStore();
  const restored = persistStore(after);
  render(
    <Provider store={after}>
      <PersistGate loading={<p>Restoring…</p>} persistor={restored}>
        <App />
      </PersistGate>
    </Provider>,
  );
  return { store: after, persistor: restored };
}

describe('recovering the checkout after a reload', () => {
  it('stays on the product page when nothing was in progress', async () => {
    routes();
    await reload(() => undefined);
    expect(
      await screen.findByRole('heading', { name: 'Store' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('reopens the card and delivery step with the saved contact data, but never the card', async () => {
    routes();
    await reload((store) => {
      store.dispatch(startCheckout(product().id, 2));
      store.dispatch(saveForm({ customer, delivery }));
      store.dispatch({ type: 'checkout/backToForm' });
    });
    expect(
      await screen.findByRole('dialog', { name: 'Pay with credit card' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveValue('ana@example.com');
    expect(screen.getByLabelText('City')).toHaveValue('Bogota');
    expect(screen.getByLabelText('Card number')).toHaveValue('');
    expect(screen.getByLabelText('Security code')).toHaveValue('');
  });

  it('from the summary it goes back to the form (the card token is gone) keeping the saved data', async () => {
    routes();
    const { store } = await reload((s) => {
      s.dispatch(startCheckout(product().id, 2));
      s.dispatch(saveForm({ customer, delivery }));
    });
    expect(
      await screen.findByRole('dialog', { name: 'Pay with credit card' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('dialog', { name: 'Review your order' }),
    ).not.toBeInTheDocument();
    expect(store.getState().checkout.step).toBe('form');
    expect(screen.getByLabelText('Full name')).toHaveValue('Ana Perez');
    expect(screen.getByLabelText('Card number')).toHaveValue('');
  });

  it('from the summary, a payment already sent is found by its idempotency key and followed, not asked for again', async () => {
    const api = routes(() =>
      json({ id: 'tx-1', accessKey: 'tx-1.signature' }, 200),
    );
    const { store } = await reload((s) => {
      s.dispatch(startCheckout(product().id, 2));
      s.dispatch(saveForm({ customer, delivery }));
    });
    expect(
      await screen.findByRole('heading', { name: /Processing your payment/ }),
    ).toBeInTheDocument();
    expect(store.getState().checkout).toMatchObject({
      step: 'status',
      transactionId: 'tx-1',
      accessKey: 'tx-1.signature',
    });
    const recover = api.calls.find((c) =>
      c.url.includes('/transactions/recover'),
    )!;
    expect(recover.headers.get('x-idempotency-key')).toBe(
      store.getState().checkout.idempotencyKey,
    );
  });

  it('keeps following the payment: it resumes with the same order after a reload', async () => {
    const api = routes();
    const { store } = await reload((s) => {
      s.dispatch(startCheckout(product().id, 2));
      s.dispatch(
        paymentCreated({ transactionId: 'tx-1', accessKey: 'tx-1.signature' }),
      );
    });
    expect(
      await screen.findByRole('heading', { name: /Processing your payment/ }),
    ).toBeInTheDocument();
    expect(store.getState().checkout).toMatchObject({
      step: 'status',
      transactionId: 'tx-1',
      accessKey: 'tx-1.signature',
    });
    const request = api.calls.find((c) =>
      c.url.includes('/transactions/tx-1'),
    )!;
    expect(request.headers.get('x-access-key')).toBe('tx-1.signature');
  });

  it('does not ask for a new card when recovery fails temporarily', async () => {
    let recoveries = 0;
    const api = routes(() =>
      ++recoveries === 1
        ? json({ message: 'Unavailable' }, 503)
        : json({ id: 'tx-1', accessKey: 'tx-1.signature' }),
    );
    const { store } = await reload((s) => {
      s.dispatch(startCheckout(product().id, 2));
      s.dispatch(saveForm({ customer, delivery }));
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'It may have gone through',
    );
    expect(store.getState().checkout.step).toBe('summary');
    expect(screen.queryByLabelText('Card number')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Back to the store' }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(
      await screen.findByRole('heading', { name: /Processing your payment/ }),
    ).toBeInTheDocument();
    const attempts = api.calls.filter((call) => call.url.endsWith('/recover'));
    expect(
      attempts.map((call) => call.headers.get('x-idempotency-key')),
    ).toEqual(Array(2).fill(store.getState().checkout.idempotencyKey));
  });

  it('when recovery keeps failing, the customer can leave for the store', async () => {
    routes(() => json({ message: 'Unavailable' }, 503));
    const { store } = await reload((s) => {
      s.dispatch(startCheckout(product().id, 2));
      s.dispatch(saveForm({ customer, delivery }));
    });
    await screen.findByRole('alert');
    await userEvent.click(
      screen.getByRole('button', { name: 'Back to the store' }),
    );
    expect(store.getState().checkout.step).toBe('product');
  });

  it('keeps the same idempotency key, so a retry after a reload still cannot charge twice', async () => {
    routes();
    let key: string | null = null;
    const { store } = await reload((s) => {
      s.dispatch(startCheckout(product().id, 2));
      key = s.getState().checkout.idempotencyKey;
    });
    await screen.findByRole('dialog');
    expect(store.getState().checkout.idempotencyKey).toBe(key);
  });

  it('never writes card data to storage: only the contact and delivery data are kept', async () => {
    routes();
    const { persistor } = await reload((s) => {
      s.dispatch(startCheckout(product().id, 2));
      s.dispatch(saveForm({ customer, delivery }));
    });
    await screen.findByRole('dialog');
    await persistor.flush();
    const stored = JSON.stringify(sessionStorage);
    expect(stored).toContain('ana@example.com');
    expect(stored).toContain('Calle 1');
    expect(stored).not.toMatch(/4242|cvc|cardToken|"number"|acceptanceToken/i);
  });
});
