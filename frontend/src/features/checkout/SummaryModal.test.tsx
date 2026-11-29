import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createAppStore } from '../../app/store';
import { mockApi, product, renderWithStore } from '../../test/utils';
import { saveForm, startCheckout } from './checkoutSlice';
import type { FormResult } from './CheckoutModal';
import { describePaymentError } from './paymentError';
import SummaryModal from './SummaryModal';

const quote = {
  productId: product().id,
  quantity: 2,
  unitPriceInPesos: 329000,
  subtotalInPesos: 658000,
  baseFeeInPesos: 3000,
  deliveryFeeInPesos: 8000,
  totalInPesos: 669000,
};
const secured: FormResult = {
  cardToken: 'tok_card_1',
  brand: 'visa',
  last4: '4242',
  acceptanceToken: 'acc_tok',
  personalDataAuthToken: 'pda_tok',
  customer: {
    email: 'ana@example.com',
    fullName: 'Ana Perez',
    phone: '3001234567',
  },
  delivery: {
    address: 'Calle 1 # 2-3',
    city: 'Bogota',
    region: 'Cundinamarca',
    postalCode: '110111',
  },
};
const created = { id: 'tx-1', accessKey: 'tx-1.signature', status: 'PENDING' };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const setup = (routes: Record<string, unknown> = {}) => {
  const store = createAppStore();
  store.dispatch(startCheckout(product().id, 2));
  store.dispatch(
    saveForm({ customer: secured.customer, delivery: secured.delivery }),
  );
  const api = mockApi({
    'GET /products/11111111-1111-4111-8111-111111111111': product(),
    'GET /quote': quote,
    'POST /transactions': () => json(created, 201),
    ...routes,
  });
  const view = renderWithStore(<SummaryModal secured={secured} />, store);
  return { api, ...view, user: userEvent.setup() };
};

// The button only becomes real once the total is known: wait for that, not for any button called Pay.
const payButton = () => screen.findByRole('button', { name: /Pay .*669\.000/ });

describe('SummaryModal', () => {
  it('shows the product, the three amounts and the total, in pesos', async () => {
    setup();
    expect(await screen.findByText('Mechanical Keyboard')).toBeInTheDocument();
    expect(await screen.findByText(/Product \(2 ×/)).toBeInTheDocument();
    const text = document.body.textContent!.replace(/\s/g, ' ');
    for (const amount of ['658.000', '3.000', '8.000', '669.000'])
      expect(text).toContain(amount);
    expect(screen.getByText('Base fee')).toBeInTheDocument();
    expect(screen.getByText('Delivery')).toBeInTheDocument();
    expect(screen.getByText('Total')).toBeInTheDocument();
    expect(screen.getByText('Card: Visa ending in 4242')).toBeInTheDocument();
    expect(
      screen.getByText('Delivery to: Calle 1 # 2-3, Bogota'),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: /Pay .*669\.000/ }),
    ).toBeEnabled();
  });

  it('asks the backend for the quote of this product and quantity', async () => {
    const { api } = setup();
    await payButton();
    const call = api.calls.find((c) => c.url.includes('/quote'))!;
    expect(new URL(call.url).searchParams.get('quantity')).toBe('2');
    expect(new URL(call.url).searchParams.get('productId')).toBe(product().id);
  });

  it('pays: sends the card token and both acceptance tokens, then moves to the final status', async () => {
    const { store, api, user } = setup();
    await user.click(await payButton());

    await waitFor(() => expect(store.getState().checkout.step).toBe('status'));
    expect(store.getState().checkout).toMatchObject({
      transactionId: 'tx-1',
      accessKey: 'tx-1.signature',
    });

    const request = api.calls.find(
      (c) => c.method === 'POST' && c.url.endsWith('/transactions'),
    )!;
    const body = await request.clone().json();
    expect(body).toEqual({
      idempotencyKey: store.getState().checkout.idempotencyKey,
      productId: product().id,
      quantity: 2,
      cardToken: 'tok_card_1',
      acceptanceToken: 'acc_tok',
      personalDataAuthToken: 'pda_tok',
      customer: secured.customer,
      delivery: secured.delivery,
    });
    expect(JSON.stringify(body)).not.toMatch(/4242|cvc|cardNumber/i); // no card data, only the token
  });

  it('shows progress and cannot be submitted twice while the payment is being created', async () => {
    let release!: () => void;
    const { api, store, user } = setup({
      'POST /transactions': () =>
        new Promise<Response>(
          (resolve) => (release = () => resolve(json(created, 201))),
        ),
    });
    await user.click(await payButton());
    const busy = await screen.findByRole('button', { name: 'Processing…' });
    expect(busy).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(store.getState().checkout.step).toBe('summary');
    await user.click(busy);
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    release();
    await waitFor(() => expect(store.getState().checkout.step).toBe('status'));
  });

  it('locks Back and Escape before requesting the payment, while terms are refreshing', async () => {
    let release!: (response: Response) => void;
    const { api, store, user } = setup({
      'GET /payment/terms': () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    });
    await user.click(await payButton());
    expect(
      await screen.findByRole('button', { name: 'Processing…' }),
    ).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(store.getState().checkout.step).toBe('summary');
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    release(json({}, 503));
    await waitFor(() => expect(store.getState().checkout.step).toBe('status'));
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  it.each([
    [409, /not enough units/, true],
    [400, /was not accepted/, true],
    [502, /card was not charged/, true],
  ])(
    'answers %i with a clear message and a fresh idempotency key',
    async (status, message, renewed) => {
      const { store, user } = setup({
        'POST /transactions': () =>
          json(
            {
              message: 'x',
              ...(status === 502 ? { code: 'GATEWAY_REJECTED' } : {}),
            },
            status,
          ),
      });
      const before = store.getState().checkout.idempotencyKey;
      await user.click(await payButton());
      expect(await screen.findByRole('alert')).toHaveTextContent(message);
      expect(store.getState().checkout.step).toBe('summary');
      expect(store.getState().checkout.idempotencyKey !== before).toBe(renewed); // a refusal is final for that key
    },
  );

  it('after a refusal the same card token cannot be paid again: Pay stays disabled until the user goes back', async () => {
    const { user } = setup({
      'POST /transactions': () => json({ code: 'GATEWAY_REJECTED' }, 502),
    });
    await user.click(await payButton());
    await screen.findByRole('alert');
    expect(await payButton()).toBeDisabled();
  });

  it('pays with acceptance tokens requested right before paying, not the ones from the form', async () => {
    const { api, user } = setup({
      'GET /payment/terms': {
        terms: { token: 'fresh_acc', permalink: 'https://t.test/a' },
        personalDataAuth: { token: 'fresh_pda', permalink: 'https://t.test/b' },
      },
    });
    await user.click(await payButton());
    await waitFor(() =>
      expect(api.calls.some((c) => c.url.endsWith('/transactions'))).toBe(true),
    );
    const post = api.calls.find((c) => c.url.endsWith('/transactions'))!;
    expect(await post.clone().json()).toMatchObject({
      acceptanceToken: 'fresh_acc',
      personalDataAuthToken: 'fresh_pda',
    });
  });

  it('falls back to the accepted tokens when the terms cannot be refreshed', async () => {
    const { api, user } = setup({
      'GET /payment/terms': () => json({ message: 'down' }, 500),
    });
    await user.click(await payButton());
    await waitFor(() =>
      expect(api.calls.some((c) => c.url.endsWith('/transactions'))).toBe(true),
    );
    const post = api.calls.find((c) => c.url.endsWith('/transactions'))!;
    expect(await post.clone().json()).toMatchObject({
      acceptanceToken: 'acc_tok',
      personalDataAuthToken: 'pda_tok',
    });
  });

  it.each(['network error', 'proxy 502'])(
    'keeps the same key after %s and prevents leaving before retry',
    async (failure) => {
      let attempts = 0;
      const { store, user } = setup({
        'POST /transactions': () => {
          attempts += 1;
          if (attempts === 1) {
            if (failure === 'proxy 502')
              return json({ message: 'Bad Gateway' }, 502);
            throw new TypeError('network down');
          }
          return json(created, 201);
        },
      });
      const key = store.getState().checkout.idempotencyKey;
      await user.click(await payButton());
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'could not confirm the result',
      );
      expect(store.getState().checkout.idempotencyKey).toBe(key);
      expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
      await user.keyboard('{Escape}');
      expect(store.getState().checkout.step).toBe('summary');
      await user.click(await payButton());
      await waitFor(() =>
        expect(store.getState().checkout.step).toBe('status'),
      );
    },
  );

  it('after an uncertain result the customer can still leave for the store', async () => {
    const { store, user } = setup({
      'POST /transactions': () => json({ message: 'Bad Gateway' }, 502),
    });
    await user.click(await payButton());
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Back to the store' }));
    expect(store.getState().checkout.step).toBe('product');
  });

  it('goes back to the form with Back and with Escape', async () => {
    const { store, user } = setup();
    await user.click(await screen.findByRole('button', { name: 'Back' }));
    expect(store.getState().checkout.step).toBe('form');

    const second = setup();
    await screen.findAllByRole('button', { name: 'Back' });
    await second.user.keyboard('{Escape}');
    expect(second.store.getState().checkout.step).toBe('form');
  });

  it('cannot pay until the total is known, and offers to go back when the quote fails', async () => {
    const { store, user } = setup({
      'GET /quote': () => json({ message: 'out of stock' }, 409),
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'not enough units',
    );
    expect(screen.getByRole('button', { name: 'Pay' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Go back' }));
    expect(store.getState().checkout.step).toBe('form');
  });

  it('says so when the total cannot be calculated', async () => {
    setup({ 'GET /quote': () => json({}, 500) });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not calculate the total',
    );
  });

  it('shows loading states first', async () => {
    setup();
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(screen.getByText('Calculating the total…')).toBeInTheDocument();
    await screen.findByRole('button', { name: /Pay .*669/ });
  });
});

describe('describePaymentError', () => {
  it('only lets the customer retry as is for an uncertain result', () => {
    expect(describePaymentError({ status: 'FETCH_ERROR' }).canRetry).toBe(true);
    expect(describePaymentError(undefined).canRetry).toBe(true);
    expect(describePaymentError({ status: 502 }).canRetry).toBe(true);
    expect(
      describePaymentError({ status: 502, data: { code: 'GATEWAY_REJECTED' } })
        .canRetry,
    ).toBe(false);
    for (const status of [400, 409])
      expect(describePaymentError({ status }).canRetry).toBe(false);
  });
});
