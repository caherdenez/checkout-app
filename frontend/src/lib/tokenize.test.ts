import { TokenizationError, tokenizeCard } from './tokenize';

const card = {
  number: '4242 4242 4242 4242',
  cvc: '123',
  expiry: '12/30',
  holder: ' Ana Perez ',
};
const answer = (body: unknown, status = 201) =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    }),
  );
const lastCall = () => {
  const [url, init] = (fetch as jest.Mock).mock.calls.at(-1)!;
  return { url: url as string, init: init as RequestInit };
};

describe('tokenizeCard', () => {
  it('sends the card straight to the gateway with the public key and returns the token', async () => {
    globalThis.fetch = jest.fn(() =>
      answer({ data: { id: 'tok_123' } }),
    ) as unknown as typeof fetch;
    await expect(tokenizeCard(card)).resolves.toBe('tok_123');
    const { url, init } = lastCall();
    expect(url).toBe('https://gateway.test/v1/tokens/cards');
    expect((init.headers as Record<string, string>).authorization).toBe(
      'Bearer pub_test_key',
    );
    expect(JSON.parse(init.body as string)).toEqual({
      number: '4242424242424242',
      cvc: '123',
      exp_month: '12',
      exp_year: '30',
      card_holder: 'Ana Perez',
    });
  });

  it('never contacts our own API: only the gateway sees the card', async () => {
    globalThis.fetch = jest.fn(() =>
      answer({ data: { id: 'tok_1' } }),
    ) as unknown as typeof fetch;
    await tokenizeCard(card);
    expect(lastCall().url).not.toContain('api.test');
  });

  it('reports a rejected card without echoing what the gateway said', async () => {
    globalThis.fetch = jest.fn(() =>
      answer(
        { error: { messages: { number: ['bad card 4242424242424242'] } } },
        422,
      ),
    ) as unknown as typeof fetch;
    const error = await tokenizeCard(card).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TokenizationError);
    expect(error).toMatchObject({
      reason: 'rejected',
      message: 'The card was not accepted',
    });
    expect(String((error as Error).message)).not.toContain('4242');
  });

  it('reports an unreachable gateway for server errors, network failures and unreadable answers', async () => {
    globalThis.fetch = jest.fn(() =>
      answer({}, 503),
    ) as unknown as typeof fetch;
    await expect(tokenizeCard(card)).rejects.toMatchObject({
      reason: 'unreachable',
    });

    globalThis.fetch = jest.fn(() =>
      Promise.reject(new TypeError('network')),
    ) as unknown as typeof fetch;
    await expect(tokenizeCard(card)).rejects.toMatchObject({
      reason: 'unreachable',
    });

    globalThis.fetch = jest.fn(() =>
      Promise.resolve(new Response('not json', { status: 201 })),
    ) as unknown as typeof fetch;
    await expect(tokenizeCard(card)).rejects.toMatchObject({
      reason: 'unreachable',
    });

    globalThis.fetch = jest.fn(() =>
      answer({ data: {} }),
    ) as unknown as typeof fetch;
    await expect(tokenizeCard(card)).rejects.toMatchObject({
      reason: 'unreachable',
    });
  });
});
