import { contractUrl, loadContractPdf } from './contractPdf';

const url = 'https://terms.test/contract.pdf';
const signal = new AbortController().signal;

describe('official contract preview', () => {
  it('accepts only absolute HTTPS URLs without credentials', () => {
    expect(contractUrl(url)).toBe(url);
    for (const invalid of [
      'not a url',
      'javascript:alert(1)',
      'data:application/pdf,abc',
      'http://terms.test/contract.pdf',
      'https://user:pass@terms.test/contract.pdf',
    ]) {
      expect(contractUrl(invalid)).toBeNull();
    }
  });

  it('fetches a bounded PDF with no credentials and no referrer', async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('%PD'));
        controller.enqueue(new TextEncoder().encode('F-1.7\n'));
        controller.close();
      },
    });
    globalThis.fetch = jest.fn().mockResolvedValue(new Response(body));
    const pdf = await loadContractPdf(url, signal);
    expect(pdf.type).toBe('application/pdf');
    expect(pdf.size).toBe(9);
    expect(fetch).toHaveBeenCalledWith(url, {
      signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  });

  it.each([
    ['an HTTP error', () => new Response('', { status: 403 })],
    ['an empty response', () => new Response(null)],
    [
      'an oversized content-length',
      () =>
        new Response('%PDF-1.7', { headers: { 'Content-Length': '10485761' } }),
    ],
    [
      'an oversized streaming response',
      () => new Response(new Uint8Array(10 * 1024 * 1024 + 1)),
    ],
    [
      'HTML instead of a document',
      () =>
        new Response('<html>blocked</html>', {
          headers: { 'Content-Type': 'application/pdf' },
        }),
    ],
  ])('refuses %s', async (_description, response) => {
    globalThis.fetch = jest.fn().mockResolvedValue(response());
    await expect(loadContractPdf(url, signal)).rejects.toThrow();
  });
});
