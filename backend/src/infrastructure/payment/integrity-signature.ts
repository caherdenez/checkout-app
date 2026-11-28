import { createHash } from 'node:crypto';

/** SHA-256 of reference + amount in cents + currency + integrity secret, hex encoded. */
export const integritySignature = (
  reference: string,
  amountInCents: number,
  currency: string,
  secret: string,
): string =>
  createHash('sha256')
    .update(`${reference}${amountInCents}${currency}${secret}`)
    .digest('hex');
