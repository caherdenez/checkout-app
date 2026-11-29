import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { mockApi, product, renderWithStore } from './test/utils';

describe('App flow', () => {
  it('opens the card and delivery step over the product page when the customer chooses to pay', async () => {
    mockApi({
      'GET /products': [product()],
      'GET /payment/terms': {
        terms: { token: 'a', permalink: 'https://t.test/a' },
        personalDataAuth: { token: 'b', permalink: 'https://t.test/b' },
      },
    });
    const { store } = renderWithStore(<App />);
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', { name: 'Pay with credit card' }),
    );
    expect(store.getState().checkout.step).toBe('form');
    expect(
      screen.getByRole('dialog', { name: 'Pay with credit card' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Store' })).toBeInTheDocument(); // the page stays behind it

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(store.getState().checkout.step).toBe('product');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
