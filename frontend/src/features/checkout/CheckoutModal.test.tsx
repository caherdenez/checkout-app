import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderWithStore } from '../../test/utils';
import CheckoutModal from './CheckoutModal';

const terms = {
  terms: { token: 'acc_tok', permalink: 'https://terms.test/a' },
  personalDataAuth: { token: 'pda_tok', permalink: 'https://terms.test/b' },
};
const tokenAnswer = () =>
  new Response(JSON.stringify({ data: { id: 'tok_card_1' } }), {
    status: 201,
    headers: { 'content-type': 'application/json' },
  });

const renderModal = (routes: Record<string, unknown> = {}) => {
  const onDone = jest.fn();
  const onCancel = jest.fn();
  const api = mockApi({
    'GET /payment/terms': terms,
    'POST /v1/tokens/cards': tokenAnswer,
    ...routes,
  });
  const view = renderWithStore(
    <CheckoutModal onDone={onDone} onCancel={onCancel} />,
  );
  return { onDone, onCancel, api, ...view, user: userEvent.setup() };
};

type User = ReturnType<typeof userEvent.setup>;
const type = async (user: User, label: string | RegExp, text: string) => {
  const field = screen.getByLabelText(label);
  await user.clear(field);
  await user.type(field, text);
};
const fillEverything = async (
  user: User,
  over: Partial<Record<string, string>> = {},
) => {
  await type(user, 'Card number', over.number ?? '4242424242424242');
  await type(user, 'Name on the card', over.holder ?? 'Ana Perez');
  await type(user, /Expiry/, over.expiry ?? '1230');
  await type(user, 'Security code', over.cvc ?? '123');
  await type(user, 'Email', 'ana@example.com');
  await type(user, 'Full name', 'Ana Perez');
  await type(user, 'Phone', '3001234567');
  await type(user, 'Address', 'Calle 1 # 2-3');
  await type(user, 'City', 'Bogota');
  await type(user, 'Region', 'Cundinamarca');
  await type(user, 'Postal code', '110111');
};
const acceptBoth = async (user: User) => {
  await user.click(
    await screen.findByRole('checkbox', { name: /terms and conditions/ }),
  );
  await user.click(screen.getByRole('checkbox', { name: /personal data/ }));
};

describe('CheckoutModal', () => {
  it('is a dialog with the card, contact, delivery and terms sections', async () => {
    renderModal();
    const dialog = screen.getByRole('dialog', { name: 'Pay with credit card' });
    for (const legend of ['Card', 'Contact', 'Delivery', 'Terms']) {
      expect(
        within(dialog).getByRole('group', { name: legend }),
      ).toBeInTheDocument();
    }
    await screen.findByRole('checkbox', { name: /terms and conditions/ });
  });

  it('formats the card number and the expiry while typing, and keeps only digits in the code', async () => {
    const { user } = renderModal();
    await type(user, 'Card number', '4242424242424242');
    expect(screen.getByLabelText('Card number')).toHaveValue(
      '4242 4242 4242 4242',
    );
    await type(user, /Expiry/, '1230');
    expect(screen.getByLabelText(/Expiry/)).toHaveValue('12/30');
    await type(user, 'Security code', '12ab345');
    expect(screen.getByLabelText('Security code')).toHaveValue('123');
  });

  it('shows the Visa or Mastercard logo as soon as the brand is known', async () => {
    const { user } = renderModal();
    expect(screen.queryByRole('img', { name: 'Visa' })).not.toBeInTheDocument();
    await type(user, 'Card number', '4');
    expect(screen.getByRole('img', { name: 'Visa' })).toBeInTheDocument();
    await type(user, 'Card number', '55');
    expect(screen.getByRole('img', { name: 'Mastercard' })).toBeInTheDocument();
    await type(user, 'Card number', '37');
    expect(
      screen.queryByRole('img', { name: /Visa|Mastercard/ }),
    ).not.toBeInTheDocument();
  });

  it('shows every problem at once and moves focus to the first invalid field', async () => {
    const { user, onDone } = renderModal();
    await screen.findByRole('checkbox', { name: /terms and conditions/ });
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(screen.getByText('Enter the card number')).toBeInTheDocument();
    expect(screen.getByText('Enter the name on the card')).toBeInTheDocument();
    expect(screen.getByText('Enter the expiry date')).toBeInTheDocument();
    expect(screen.getByText('Enter the security code')).toBeInTheDocument();
    expect(screen.getByText('Enter your email')).toBeInTheDocument();
    expect(screen.getByText('Enter the delivery address')).toBeInTheDocument();
    expect(
      screen.getByText('Accept the terms to continue'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Accept the personal data authorization to continue'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Card number')).toHaveFocus();
    expect(screen.getByLabelText('Card number')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(onDone).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a card number that fails the check',
      { number: '4242424242424241' },
      'The card number is not valid',
    ],
    [
      'a brand that is not accepted',
      { number: '378282246310005' },
      'Only Visa and Mastercard are accepted',
    ],
    ['an expired card', { expiry: '0120' }, 'The card has expired'],
    ['a short security code', { cvc: '12' }, 'The security code has 3 digits'],
    [
      'a short holder name',
      { holder: 'Ana' },
      'Enter the full name on the card',
    ],
  ])(
    'refuses %s without contacting the gateway',
    async (_name, over, message) => {
      const { user, onDone, api } = renderModal();
      await fillEverything(user, over);
      await acceptBoth(user);
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(api.calls.some((c) => c.url.includes('/tokens/cards'))).toBe(
        false,
      );
      expect(onDone).not.toHaveBeenCalled();
    },
  );

  it('opens both contracts in the checkout, with a copyable link if the PDF cannot load', async () => {
    const { user, onDone, onCancel, api } = renderModal();
    await type(user, 'Email', 'ana@example.com');
    const readTerms = await screen.findByRole('button', {
      name: 'Read terms and conditions',
    });
    const readData = screen.getByRole('button', {
      name: 'Read personal data authorization',
    });
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(api.calls.some((call) => call.url === terms.terms.permalink)).toBe(
      false,
    );
    await user.click(readTerms);

    const panel = screen.getByRole('region', { name: 'Terms and conditions' });
    expect(
      await within(panel).findByText(/couldn’t show the PDF/),
    ).toBeInTheDocument();
    const open = within(panel).getByRole('link', { name: 'Open the PDF' });
    expect(open).toHaveAttribute('href', terms.terms.permalink);
    expect(open).toHaveAttribute('target', '_blank');
    expect(open).toHaveAttribute('rel', 'noopener noreferrer');
    const link = within(panel).getByLabelText('Official document link');
    expect(link).toHaveValue(terms.terms.permalink);
    expect(link).toHaveAttribute('readonly');
    const copy = jest
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue();
    await user.click(within(panel).getByRole('button', { name: 'Copy link' }));
    expect(copy).toHaveBeenCalledWith(terms.terms.permalink);
    expect(await within(panel).findByText('Link copied.')).toBeInTheDocument();
    copy.mockRestore();
    await user.click(
      screen.getByRole('button', { name: 'Hide terms and conditions' }),
    );
    expect(panel).not.toBeVisible();

    await user.click(readData);
    const dataPanel = screen.getByRole('region', {
      name: 'Personal data authorization',
    });
    expect(
      within(dataPanel).getByLabelText('Official document link'),
    ).toHaveValue(terms.personalDataAuth.permalink);
    expect(screen.getByLabelText('Email')).toHaveValue('ana@example.com');
    expect(
      screen.getByRole('checkbox', { name: /terms and conditions/ }),
    ).not.toBeChecked();
    expect(
      screen.getByRole('checkbox', { name: /personal data/ }),
    ).not.toBeChecked();
    expect(onCancel).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('shows a PDF from a local blob URL and releases it when closed', async () => {
    const create = jest
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:local-contract');
    const revoke = jest
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => undefined);
    try {
      const { user } = renderModal({
        'GET /a': () => new Response('%PDF-1.7'),
      });
      await user.click(
        await screen.findByRole('button', {
          name: 'Read terms and conditions',
        }),
      );
      expect(
        await screen.findByTitle('Terms and conditions PDF'),
      ).toHaveAttribute('src', 'blob:local-contract');
      await user.click(
        screen.getByRole('button', { name: 'Hide terms and conditions' }),
      );
      expect(
        screen.queryByTitle('Terms and conditions PDF'),
      ).not.toBeInTheDocument();
      expect(revoke).toHaveBeenCalledWith('blob:local-contract');
    } finally {
      create.mockRestore();
      revoke.mockRestore();
    }
  });

  it('does not proceed when an official link is invalid', async () => {
    const { user, api } = renderModal({
      'GET /payment/terms': {
        ...terms,
        terms: { ...terms.terms, permalink: 'javascript:void(0)' },
      },
    });
    await user.click(
      await screen.findByRole('button', { name: 'Read terms and conditions' }),
    );
    expect(
      screen.getByText('The official document link is unavailable.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    expect(api.calls).toHaveLength(1);
  });

  it('still needs both contract acceptances', async () => {
    const { user, onDone } = renderModal();
    await fillEverything(user);
    await screen.findByRole('button', { name: 'Read terms and conditions' });
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onDone).not.toHaveBeenCalled();
    expect(
      screen.getByText('Accept the terms to continue'),
    ).toBeInTheDocument();
  });

  it('tokenizes the card, then hands over the token, the contract tokens and the data (never the card)', async () => {
    const { user, onDone, api, store } = renderModal();
    await fillEverything(user);
    await acceptBoth(user);
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    const result = onDone.mock.calls[0][0];
    expect(result).toMatchObject({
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
    });
    // the card number and CVC are in no result, no store, and no request to our own API
    expect(JSON.stringify(result)).not.toMatch(/4242 ?4242|"cvc"|123"/);
    expect(JSON.stringify(store.getState())).not.toContain('4242424242424242');
    const tokenCall = api.calls.find((c) => c.url.includes('/tokens/cards'))!;
    expect(tokenCall.url.startsWith('https://gateway.test')).toBe(true);
    expect(
      api.calls
        .filter((c) => c.url.startsWith('http://api.test'))
        .every((c) => c.method === 'GET'),
    ).toBe(true);
  });

  it('keeps the form and explains when the gateway rejects the card', async () => {
    const { user, onDone } = renderModal({
      'POST /v1/tokens/cards': () =>
        new Response('{"error":{"messages":{"number":["bad"]}}}', {
          status: 422,
        }),
    });
    await fillEverything(user);
    await acceptBoth(user);
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The card was not accepted',
    );
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Card number')).toHaveValue(
      '4242 4242 4242 4242',
    );
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
  });

  it('asks to try again when the gateway cannot be reached', async () => {
    const { user } = renderModal({
      'POST /v1/tokens/cards': () => new Response('{}', { status: 503 }),
    });
    await fillEverything(user);
    await acceptBoth(user);
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not verify the card right now',
    );
  });

  it('shows progress while the card is being secured and blocks a second submit', async () => {
    let release!: () => void;
    const { user, onDone } = renderModal({
      'POST /v1/tokens/cards': () =>
        new Promise<Response>(
          (resolve) => (release = () => resolve(tokenAnswer())),
        ),
    });
    await fillEverything(user);
    await acceptBoth(user);
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    const busy = await screen.findByRole('button', {
      name: 'Securing your card…',
    });
    expect(busy).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    release();
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  });

  it('cancels', async () => {
    const { user, onCancel } = renderModal();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('blocks payment and offers a retry when the terms cannot be loaded', async () => {
    let healthy = false;
    const { user } = renderModal({
      'GET /payment/terms': () =>
        healthy
          ? new Response(JSON.stringify(terms), {
              headers: { 'content-type': 'application/json' },
            })
          : new Response('{}', { status: 502 }),
    });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('could not load the terms');
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    healthy = true;
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByRole('checkbox', { name: /terms and conditions/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
  });

  it('starts with the contact and delivery data already saved in the checkout', async () => {
    mockApi({ 'GET /payment/terms': terms });
    const { createAppStore } = await import('../../app/store');
    const { saveForm, startCheckout } = await import('./checkoutSlice');
    const store = createAppStore();
    store.dispatch(startCheckout('p1', 1));
    store.dispatch(
      saveForm({
        customer: {
          email: 'luis@example.com',
          fullName: 'Luis Gomez',
          phone: '3115556666',
        },
        delivery: {
          address: 'Carrera 7',
          city: 'Cali',
          region: 'Valle',
          postalCode: '760001',
        },
      }),
    );
    renderWithStore(
      <CheckoutModal onDone={() => undefined} onCancel={() => undefined} />,
      store,
    );
    expect(screen.getByLabelText('Email')).toHaveValue('luis@example.com');
    expect(screen.getByLabelText('City')).toHaveValue('Cali');
    expect(screen.getByLabelText('Card number')).toHaveValue(''); // the card is never remembered
  });
});
