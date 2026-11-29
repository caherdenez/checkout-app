import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, product, renderWithStore } from '../../test/utils';
import ProductPage from './ProductPage';

const keyboard = product();
const stand = product({
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Laptop Stand',
  priceInPesos: 99000,
  stock: 1,
});
const soldOut = product({
  id: '33333333-3333-4333-8333-333333333333',
  name: 'USB-C Hub',
  stock: 0,
});

describe('ProductPage', () => {
  it('shows what is for sale with price, description and the units left', async () => {
    mockApi({ 'GET /products': [keyboard, stand] });
    renderWithStore(<ProductPage />);

    const card = await screen.findByRole('article', {
      name: 'Mechanical Keyboard',
    });
    expect(
      within(card).getByText('Compact 75% hot-swap keyboard.'),
    ).toBeInTheDocument();
    expect(within(card).getByText(/329\.000/)).toBeInTheDocument();
    expect(within(card).getByText('25 units available')).toBeInTheDocument();
    expect(
      screen.getByRole('article', { name: 'Laptop Stand' }),
    ).toHaveTextContent('1 unit available');
    expect(
      within(card).getByRole('img', { name: 'Mechanical Keyboard' }),
    ).toHaveAttribute('loading', 'lazy');
  });

  it('shows a loading message and then the products', async () => {
    mockApi({ 'GET /products': [keyboard] });
    renderWithStore(<ProductPage />);
    expect(screen.getByText('Loading products…')).toBeInTheDocument();
    await screen.findByRole('article');
    expect(screen.queryByText('Loading products…')).not.toBeInTheDocument();
  });

  it('disables payment for a product that is sold out', async () => {
    mockApi({ 'GET /products': [soldOut] });
    renderWithStore(<ProductPage />);
    const card = await screen.findByRole('article', { name: 'USB-C Hub' });
    expect(within(card).getByText('Sold out')).toBeInTheDocument();
    expect(
      within(card).getByRole('button', { name: 'Pay with credit card' }),
    ).toBeDisabled();
    expect(
      within(card).queryByRole('group', { name: /Quantity/ }),
    ).not.toBeInTheDocument();
  });

  it('keeps the quantity between 1 and the units available', async () => {
    mockApi({ 'GET /products': [stand] });
    renderWithStore(<ProductPage />);
    const card = await screen.findByRole('article', { name: 'Laptop Stand' });
    const user = userEvent.setup();
    expect(
      within(card).getByRole('button', { name: 'Decrease quantity' }),
    ).toBeDisabled();
    expect(
      within(card).getByRole('button', { name: 'Increase quantity' }),
    ).toBeDisabled(); // only 1 unit
    expect(within(card).getByLabelText('Quantity')).toHaveTextContent('1');
    expect(user).toBeDefined();
  });

  it('never lets the quantity pass the per-purchase limit of 10', async () => {
    mockApi({ 'GET /products': [keyboard] });
    renderWithStore(<ProductPage />);
    const card = await screen.findByRole('article');
    const user = userEvent.setup();
    const more = within(card).getByRole('button', {
      name: 'Increase quantity',
    });
    for (let i = 0; i < 12; i++)
      if (!(more as HTMLButtonElement).disabled) await user.click(more);
    expect(within(card).getByLabelText('Quantity')).toHaveTextContent('10');
    expect(more).toBeDisabled();
    await user.click(
      within(card).getByRole('button', { name: 'Decrease quantity' }),
    );
    expect(within(card).getByLabelText('Quantity')).toHaveTextContent('9');
  });

  it('starts the checkout with the chosen product and quantity', async () => {
    mockApi({ 'GET /products': [keyboard] });
    const { store } = renderWithStore(<ProductPage />);
    const card = await screen.findByRole('article');
    const user = userEvent.setup();
    await user.click(
      within(card).getByRole('button', { name: 'Increase quantity' }),
    );
    await user.click(
      within(card).getByRole('button', { name: 'Pay with credit card' }),
    );
    expect(store.getState().checkout).toMatchObject({
      step: 'form',
      productId: keyboard.id,
      quantity: 2,
    });
  });

  it('offers to try again when the products cannot be loaded', async () => {
    let healthy = false;
    mockApi({
      'GET /products': () =>
        healthy
          ? new Response(JSON.stringify([keyboard]), {
              headers: { 'content-type': 'application/json' },
            })
          : new Response('{}', {
              status: 500,
              headers: { 'content-type': 'application/json' },
            }),
    });
    renderWithStore(<ProductPage />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('could not load the products');
    healthy = true;
    await userEvent
      .setup()
      .click(within(alert).getByRole('button', { name: 'Try again' }));
    await screen.findByRole('article', { name: 'Mechanical Keyboard' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says so when there are no products', async () => {
    mockApi({ 'GET /products': [] });
    renderWithStore(<ProductPage />);
    await waitFor(() =>
      expect(
        screen.getByText('There are no products yet.'),
      ).toBeInTheDocument(),
    );
  });

  it('replaces a broken image with a placeholder instead of a broken icon', async () => {
    mockApi({ 'GET /products': [keyboard] });
    renderWithStore(<ProductPage />);
    const image = await screen.findByRole('img', {
      name: 'Mechanical Keyboard',
    });
    image.dispatchEvent(new Event('error'));
    expect(
      await screen.findByRole('img', { name: /image unavailable/ }),
    ).toBeInTheDocument();
  });
});
