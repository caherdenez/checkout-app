import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { Provider } from 'react-redux';
import { createAppStore } from '../app/store';

/** Renders with a fresh store (no persistence, so tests never share state). */
export function renderWithStore(ui: ReactElement, store = createAppStore()) {
  return { store, ...render(<Provider store={store}>{ui}</Provider>) };
}

type Handler = unknown | ((request: Request) => Response | Promise<Response>);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

/**
 * Replaces fetch with routes keyed by "METHOD /path". A value is the JSON body to answer with, or
 * a function that builds the whole Response. Unknown routes answer 404, like the real API.
 */
export function mockApi(routes: Record<string, Handler>) {
  const calls: Request[] = [];
  globalThis.fetch = jest.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const request =
        input instanceof Request ? input : new Request(input, init);
      calls.push(request);
      const handler =
        routes[`${request.method} ${new URL(request.url).pathname}`];
      if (handler === undefined) return json({ message: 'Not found' }, 404);
      return typeof handler === 'function' ? handler(request) : json(handler);
    },
  ) as unknown as typeof fetch;
  return { calls };
}

export const product = (
  over: Partial<import('../api/types').Product> = {},
) => ({
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Mechanical Keyboard',
  description: 'Compact 75% hot-swap keyboard.',
  priceInPesos: 329000,
  stock: 25,
  imageUrl: 'https://img.test/keyboard.png',
  ...over,
});
