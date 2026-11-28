import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Checkout access keys. Creating a payment returns a key that proves who may read it: the
 * transaction, its customer and its delivery. The key is `<transactionId>.<HMAC>`, signed with a
 * server secret, so nothing has to be stored and a retry of the same purchase gets the same key.
 * An unguessable UUID alone is not authorization; this is.
 */
export class AccessKeys {
  constructor(private readonly secret: string) {
    if (secret.length < 32) {
      throw new Error('ACCESS_KEY_SECRET must be at least 32 characters');
    }
  }

  issue(transactionId: string): string {
    return `${transactionId}.${this.sign(transactionId)}`;
  }

  /** The transaction id the key was issued for, or null when it is missing, malformed or forged. */
  verify(key: unknown): string | null {
    if (typeof key !== 'string') return null;
    const dot = key.lastIndexOf('.');
    if (dot < 1) return null;
    const transactionId = key.slice(0, dot);
    const given = Buffer.from(key.slice(dot + 1));
    const expected = Buffer.from(this.sign(transactionId));
    return given.length === expected.length && timingSafeEqual(given, expected)
      ? transactionId
      : null;
  }

  private sign(transactionId: string): string {
    return createHmac('sha256', this.secret)
      .update(`checkout:${transactionId}`)
      .digest('base64url');
  }
}
