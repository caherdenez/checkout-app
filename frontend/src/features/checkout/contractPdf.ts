const MAX_BYTES = 10 * 1024 * 1024;
const PDF_HEADER = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-

export function contractUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

/** Read a bounded, CORS-readable PDF. Never frame third-party HTML or send gateway credentials. */
export async function loadContractPdf(
  url: string,
  signal: AbortSignal,
): Promise<Blob> {
  const response = await fetch(url, {
    signal,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (
    !response.ok ||
    !response.body ||
    Number(response.headers.get('content-length')) > MAX_BYTES
  ) {
    throw new Error('Document unavailable');
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let length = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      length += next.value.length;
      if (length > MAX_BYTES) {
        await reader.cancel();
        throw new Error('Document too large');
      }
      chunks.push(Uint8Array.from(next.value));
    }
  } finally {
    reader.releaseLock();
  }

  const prefix = new Uint8Array(PDF_HEADER.length);
  let written = 0;
  for (const chunk of chunks) {
    const part = chunk.subarray(0, prefix.length - written);
    prefix.set(part, written);
    written += part.length;
    if (written === prefix.length) break;
  }
  if (!PDF_HEADER.every((byte, index) => byte === prefix[index])) {
    throw new Error('Document is not a PDF');
  }

  return new Blob(chunks, { type: 'application/pdf' });
}
