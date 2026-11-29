import { err, errAsync, ok, ResultAsync, type Result } from 'neverthrow';
import type {
  GatewayTransaction,
  PaymentGateway,
} from '../../application/ports';
import type { Acceptance } from '../../domain/entities';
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
const LOCAL_HOSTS = ['127.0.0.1', 'localhost'];
// Timeouts, network failures, 5xx and unreadable bodies: the outcome is unknown.
const AMBIGUOUS_4XX = new Set([408, 409, 425, 429]);
const unknown = (message: string) => err(DomainError.gateway(message, true));

const asRecord = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};

const toAcceptance = (raw: unknown): Acceptance | null => {
  const a = asRecord(raw);
  return typeof a.acceptance_token === 'string' &&
    typeof a.permalink === 'string'
    ? { token: a.acceptance_token, permalink: a.permalink }
    : null;
};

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
  private readonly baseUrl: string;

  constructor(private readonly config: PaymentGatewayConfig) {
    const { protocol, hostname } = new URL(config.baseUrl);
    if (protocol !== 'https:' && !LOCAL_HOSTS.includes(hostname)) {
      throw new Error('The payment gateway URL must use https');
    }
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
  }

  getAcceptance() {
    return this.call('GET', '/merchants/info', { auth: 'public' }).andThen(
      (body) => {
        const data = asRecord(asRecord(body).data);
        const terms = toAcceptance(data.presigned_acceptance);
        const personalDataAuth = toAcceptance(
          data.presigned_personal_data_auth,
        );
        return terms && personalDataAuth
          ? ok({ terms, personalDataAuth })
          : unknown('payment gateway returned no acceptance tokens');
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
    personalDataAuthToken: string;
  }): ResultAsync<GatewayTransaction, DomainError> {
    if (!Number.isInteger(input.amountInPesos) || input.amountInPesos <= 0) {
      return errAsync(
        DomainError.validation(
          'amount must be a positive whole number of pesos',
        ),
      );
    }
    const amountInCents = input.amountInPesos * CENTS;
    return this.call('POST', '/transactions', {
      auth: 'private',
      body: {
        acceptance_token: input.acceptanceToken,
        accept_personal_auth: input.personalDataAuthToken,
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
        payment_method: {
          type: 'CARD',
          token: input.cardToken,
          installments: 1,
        },
      },
    }).andThen((body) => toTransaction(asRecord(body).data));
  }

  getTransaction(gatewayTransactionId: string) {
    return this.call(
      'GET',
      `/transactions/${encodeURIComponent(gatewayTransactionId)}`,
      { auth: 'private' },
    ).andThen((body) => toTransaction(asRecord(body).data));
  }

  findByReference(reference: string) {
    return this.call(
      'GET',
      `/transactions?reference=${encodeURIComponent(reference)}`,
      { auth: 'private' },
    ).andThen((body) => {
      const data = asRecord(body).data;
      if (!Array.isArray(data)) {
        return unknown('payment gateway returned an unexpected list');
      }
      return data.length === 0 ? ok(null) : toTransaction(data[0]);
    });
  }

  /** Private key for transactions, public key for the merchant info. */
  private authHeaders(auth: 'public' | 'private'): Record<string, string> {
    return auth === 'private'
      ? { authorization: `Bearer ${this.config.privateKey}` }
      : { 'x-merchant-public-key': this.config.publicKey };
  }

  private call(
    method: 'GET' | 'POST',
    path: string,
    opts: { auth: 'public' | 'private'; body?: unknown },
  ): ResultAsync<unknown, DomainError> {
    // Error messages are fixed strings: never echo keys, URLs or response bodies.
    return new ResultAsync(
      (async (): Promise<Result<unknown, DomainError>> => {
        let res: Response;
        try {
          res = await fetch(`${this.baseUrl}${path}`, {
            method,
            headers: {
              'content-type': 'application/json',
              ...this.authHeaders(opts.auth),
            },
            ...(opts.body === undefined
              ? {}
              : { body: JSON.stringify(opts.body) }),
            redirect: 'error', // never follow a redirect carrying the private key
            signal: AbortSignal.timeout(this.config.timeoutMs),
          });
        } catch {
          return unknown('payment gateway unreachable');
        }
        // 408/409/425/429 can arrive after the provider already created the payment: ambiguous too.
        if (res.status >= 500 || AMBIGUOUS_4XX.has(res.status)) {
          return unknown(`payment gateway error (${res.status})`);
        }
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
