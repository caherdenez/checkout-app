import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../api/api';
import type { TransactionStatus } from '../../api/types';
import { createAppStore } from '../../app/store';
import { mockApi, product, renderWithStore } from '../../test/utils';
import { paymentCreated, startCheckout } from './checkoutSlice';
import {
  GIVE_UP_AFTER_MS,
  POLL_INTERVAL_MS,
  RETURN_AFTER_SECONDS,
  SLOW_POLL_INTERVAL_MS,
} from './statusConfig';
import StatusPage from './StatusPage';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const transaction = (status: TransactionStatus) => ({
  id: 'tx-1',
  reference: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  status,
  productId: product().id,
  customerId: 'c1',
  quantity: 2,
  subtotalInPesos: 658000,
  baseFeeInPesos: 3000,
  deliveryFeeInPesos: 8000,
  totalInPesos: 669000,
  createdAt: '2026-11-29T12:00:00Z',
  updatedAt: '2026-11-29T12:00:00Z',
});

const setup = (initial: TransactionStatus | (() => Response) = 'PENDING') => {
  const state = {
    handler:
      typeof initial === 'function'
        ? initial
        : () => json(transaction(initial)),
  };
  const store = createAppStore();
  store.dispatch(startCheckout(product().id, 2));
  store.dispatch(
    paymentCreated({ transactionId: 'tx-1', accessKey: 'tx-1.signature' }),
  );
  const apiMock = mockApi({
    'POST /transactions/tx-1/sync': () => state.handler(),
    'GET /products': [product()],
  });
  const view = renderWithStore(<StatusPage />, store);
  const statusRequests = () =>
    apiMock.calls.filter((c) => c.url.includes('/transactions/tx-1'));
  const set = (status: TransactionStatus) =>
    (state.handler = () => json(transaction(status)));
  return { calls: apiMock.calls, statusRequests, set, state, ...view };
};

const advance = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

beforeEach(() => jest.useFakeTimers({ advanceTimers: true }));
afterEach(() => jest.useRealTimers());

describe('StatusPage', () => {
  it('shows progress while the payment is pending, reading it with the access key', async () => {
    const { statusRequests } = setup('PENDING');
    expect(
      await screen.findByRole('heading', { name: /Processing your payment/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('status', { name: 'Processing' }),
    ).toBeInTheDocument();
    expect(statusRequests()[0].headers.get('x-access-key')).toBe(
      'tx-1.signature',
    );
  });

  it('keeps asking until it is resolved, shows the approval and stops asking', async () => {
    const { set, statusRequests } = setup('PENDING');
    await screen.findByRole('heading', { name: /Processing/ });
    set('APPROVED');
    await advance(POLL_INTERVAL_MS);
    expect(
      await screen.findByRole('heading', { name: 'Payment approved' }),
    ).toBeInTheDocument();
    expect(screen.getByText('aaaaaaaa')).toBeInTheDocument(); // the order reference, shortened
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(document.body.textContent!.replace(/\s/g, ' ')).toContain('669.000');

    const asked = statusRequests().length;
    await advance(POLL_INTERVAL_MS * 3);
    expect(statusRequests().length).toBe(asked); // a final result is never asked about again
  });

  it.each([
    ['DECLINED', 'Payment declined', /You can try again with another card/],
    ['VOIDED', 'Payment cancelled', /The payment was cancelled/],
    ['ERROR', 'We could not complete your payment', /Please try again/],
  ] as const)('explains a %s payment', async (status, title, text) => {
    setup(status);
    expect(
      await screen.findByRole('heading', { name: title }),
    ).toBeInTheDocument();
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('refreshes the product data once the result is known, so the store shows the new stock', async () => {
    const store = createAppStore();
    store.dispatch(startCheckout(product().id, 2));
    store.dispatch(paymentCreated({ transactionId: 'tx-1', accessKey: 'k' }));
    const mocked = mockApi({
      'POST /transactions/tx-1/sync': () => json(transaction('APPROVED')),
      'GET /products': [product()],
    });
    const subscription = store.dispatch(api.endpoints.getProducts.initiate()); // the store page is subscribed
    await subscription;
    const before = mocked.calls.filter((c) =>
      c.url.endsWith('/products'),
    ).length;
    renderWithStore(<StatusPage />, store);
    await screen.findByRole('heading', { name: 'Payment approved' });
    await waitFor(() =>
      expect(
        mocked.calls.filter((c) => c.url.endsWith('/products')).length,
      ).toBeGreaterThan(before),
    );
    subscription.unsubscribe();
  });

  it('goes back to the store with the button, forgetting the finished checkout', async () => {
    const { store } = setup('APPROVED');
    await userEvent
      .setup({ advanceTimers: jest.advanceTimersByTime })
      .click(await screen.findByRole('button', { name: 'Back to the store' }));
    expect(store.getState().checkout).toMatchObject({
      step: 'product',
      transactionId: null,
      accessKey: null,
    });
  });

  it('returns to the store by itself after a few seconds, with a visible countdown', async () => {
    const { store } = setup('APPROVED');
    await screen.findByRole('heading', { name: 'Payment approved' });
    expect(
      screen.getByText(`Returning to the store in ${RETURN_AFTER_SECONDS}s`),
    ).toBeInTheDocument();
    await advance(3000);
    expect(
      screen.getByText(
        `Returning to the store in ${RETURN_AFTER_SECONDS - 3}s`,
      ),
    ).toBeInTheDocument();
    expect(store.getState().checkout.step).toBe('status');
    await advance((RETURN_AFTER_SECONDS - 3) * 1000);
    expect(store.getState().checkout.step).toBe('product');
  });

  it('after a long wait it says the payment is kept, and can check again', async () => {
    const { set, statusRequests } = setup('PENDING');
    await screen.findByRole('heading', { name: /Processing/ });
    await advance(GIVE_UP_AFTER_MS + 1000);
    expect(
      await screen.findByRole('heading', {
        name: 'Your payment is still being processed',
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('status', { name: 'Processing' }),
    ).not.toBeInTheDocument();

    const asked = statusRequests().length;
    await advance(POLL_INTERVAL_MS * 3);
    expect(statusRequests().length).toBe(asked); // it asks slowly now, not every few seconds

    set('APPROVED');
    await userEvent
      .setup({ advanceTimers: jest.advanceTimersByTime })
      .click(screen.getByRole('button', { name: 'Check again' }));
    expect(
      await screen.findByRole('heading', { name: 'Payment approved' }),
    ).toBeInTheDocument();
  });

  it('a payment resolved after the wait still shows its result and closes the flow by itself', async () => {
    const { set, store } = setup('PENDING');
    await screen.findByRole('heading', { name: /Processing/ });
    await advance(GIVE_UP_AFTER_MS + 1000);
    await screen.findByRole('heading', {
      name: 'Your payment is still being processed',
    });
    set('APPROVED');
    await advance(SLOW_POLL_INTERVAL_MS);
    expect(
      await screen.findByRole('heading', { name: 'Payment approved' }),
    ).toBeInTheDocument();
    await advance(RETURN_AFTER_SECONDS * 1000);
    expect(store.getState().checkout.step).toBe('product');
  });

  it('tells the customer when it cannot check, and recovers by itself', async () => {
    let healthy = false;
    const { set } = setup(() =>
      healthy ? json(transaction('PENDING')) : json({}, 500),
    );
    expect(
      await screen.findByText(/trouble checking the status/),
    ).toBeInTheDocument();
    healthy = true;
    set('APPROVED');
    await advance(POLL_INTERVAL_MS);
    expect(
      await screen.findByRole('heading', { name: 'Payment approved' }),
    ).toBeInTheDocument();
  });

  it.each([401, 404])(
    'says so when the order cannot be found (%i) and offers the way back',
    async (status) => {
      const { store } = setup(() => json({ message: 'x' }, status));
      expect(
        await screen.findByRole('heading', {
          name: 'We could not find this order',
        }),
      ).toBeInTheDocument();
      await userEvent
        .setup({ advanceTimers: jest.advanceTimersByTime })
        .click(screen.getByRole('button', { name: 'Back to the store' }));
      expect(store.getState().checkout.step).toBe('product');
    },
  );
});
