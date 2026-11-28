import { err, ok, ResultAsync, type Result } from 'neverthrow';
import type {
  GatewayTransaction,
  PaymentGateway,
} from '../../application/ports';
import {
  TRANSACTION_STATUSES,
  type TransactionStatus,
} from '../../domain/entities';
import { DomainError } from '../../domain/errors';
import { integritySignature } from './integrity-signature';

export interface PaymentGatewayConfig {
  baseUrl: string;
  publicKey: string;
  privateKey: string;
  integritySecret: string;
  timeoutMs: number;
}

const CENTS = 100;
// Timeouts, network failures, 5xx and unreadable bodies: the outcome is unknown.
const unknown = (message: string) => err(DomainError.gateway(message, true));

const asRecord = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};

const toTransaction = (
  raw: unknown,
): Result<GatewayTransaction, DomainError> => {
  const t = asRecord(raw);
  const cents = t.amount_in_cents;
  if (
    typeof t.id !== 'string' ||
    typeof t.reference !== 'string' ||
    typeof t.currency !== 'string' ||
    !TRANSACTION_STATUSES.includes(t.status as TransactionStatus) ||
    typeof cents !== 'number' ||
    !Number.isInteger(cents) ||
    cents % CENTS !== 0 // whole pesos only: never round an amount silently
  ) {
    return unknown('payment gateway returned an unexpected transaction');
  }
  return ok({
    gatewayTransactionId: t.id,
    reference: t.reference,
    status: t.status as TransactionStatus,
    amountInPesos: cents / CENTS,
    currency: t.currency,
  });
};

export class HttpPaymentGateway implements PaymentGateway {
  constructor(private readonly config: PaymentGatewayConfig) {}

  getAcceptanceToken() {
    return this.call('GET', `/merchants/${this.config.publicKey}`).andThen(
      (body) => {
        const token = asRecord(
          asRecord(asRecord(body).data).presigned_acceptance,
        ).acceptance_token;
        return typeof token === 'string'
          ? ok(token)
          : unknown('payment gateway returned no acceptance token');
      },
    );
  }

  createTransaction(input: {
    reference: string;
    amountInPesos: number;
    currency: string;
    customerEmail: string;
    cardToken: string;
    acceptanceToken: string;
  }) {
    const amountInCents = input.amountInPesos * CENTS;
    return this.call('POST', '/transactions', {
      acceptance_token: input.acceptanceToken,
      amount_in_cents: amountInCents,
      currency: input.currency,
      signature: integritySignature(
        input.reference,
        amountInCents,
        input.currency,
        this.config.integritySecret,
      ),
      customer_email: input.customerEmail,
      reference: input.reference,
      payment_method: { type: 'CARD', token: input.cardToken, installments: 1 },
    }).andThen((body) => toTransaction(asRecord(body).data));
  }

  getTransaction(gatewayTransactionId: string) {
    return this.call(
      'GET',
      `/transactions/${encodeURIComponent(gatewayTransactionId)}`,
      undefined,
    ).andThen((body) => toTransaction(asRecord(body).data));
  }

  findByReference(reference: string) {
    return this.call(
      'GET',
      `/transactions?reference=${encodeURIComponent(reference)}`,
    ).andThen((body) => {
      const data = asRecord(body).data;
      if (!Array.isArray(data))
        return unknown('payment gateway returned an unexpected list');
      return data.length === 0 ? ok(null) : toTransaction(data[0]);
    });
  }

  private call(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
  ): ResultAsync<unknown, DomainError> {
    // Error messages are fixed strings: never echo keys, URLs or response bodies.
    return new ResultAsync(
      (async (): Promise<Result<unknown, DomainError>> => {
        let res: Response;
        try {
          res = await fetch(`${this.config.baseUrl}${path}`, {
            method,
            headers: {
              'content-type': 'application/json',
              // Only the transactions endpoints need the private key.
              ...(path.startsWith('/transactions')
                ? { authorization: `Bearer ${this.config.privateKey}` }
                : {}),
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            signal: AbortSignal.timeout(this.config.timeoutMs),
          });
        } catch {
          return unknown('payment gateway unreachable');
        }
        if (res.status >= 500)
          return unknown(`payment gateway error (${res.status})`);
        if (!res.ok) {
          return err(
            DomainError.gateway(
              `payment gateway rejected the request (${res.status})`,
            ),
          );
        }
        try {
          return ok(await res.json());
        } catch {
          return unknown('payment gateway returned an unreadable response');
        }
      })(),
    );
  }
}
