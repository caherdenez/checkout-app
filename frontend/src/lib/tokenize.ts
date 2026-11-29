import { config } from '../appConfig';

/** What the gateway needs to turn a card into a token. Lives only for the duration of this call. */
export interface CardInput {
  number: string;
  cvc: string;
  /** "MM/YY" */
  expiry: string;
  holder: string;
}

export class TokenizationError extends Error {
  reason: 'rejected' | 'unreachable';

  constructor(reason: 'rejected' | 'unreachable') {
    // Fixed text: never echo the gateway's answer, which may mention the card data.
    super(
      reason === 'rejected'
        ? 'The card was not accepted'
        : 'The card could not be verified',
    );
    this.name = 'TokenizationError';
    this.reason = reason;
  }
}

/**
 * Asks the payment gateway directly (browser to gateway, with the PUBLIC key) for a single-use card
 * token. The card number and CVC go to the gateway and nowhere else; our backend only ever receives
 * the token.
 */
export async function tokenizeCard(card: CardInput): Promise<string> {
  const [month, year] = card.expiry.split('/');
  let response: Response;
  try {
    response = await fetch(`${config.paymentApiUrl}/tokens/cards`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.paymentPublicKey}`,
      },
      body: JSON.stringify({
        number: card.number.replace(/\D/g, ''),
        cvc: card.cvc,
        exp_month: month,
        exp_year: year,
        card_holder: card.holder.trim(),
      }),
    });
  } catch {
    throw new TokenizationError('unreachable');
  }
  if (!response.ok)
    throw new TokenizationError(
      response.status >= 500 ? 'unreachable' : 'rejected',
    );
  const body: unknown = await response.json().catch(() => null);
  const token = (body as { data?: { id?: unknown } } | null)?.data?.id;
  if (typeof token !== 'string') throw new TokenizationError('unreachable');
  return token;
}
