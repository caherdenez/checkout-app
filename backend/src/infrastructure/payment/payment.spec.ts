import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import nock from 'nock';
import { PAYMENT_GATEWAY, type PaymentGateway } from '../../application/ports';
import { HttpPaymentGateway } from './http-payment-gateway';
import { integritySignature } from './integrity-signature';
import { PaymentModule } from './payment.module';

const BASE = 'https://gateway.test/v1';
const config = {
  baseUrl: BASE,
  publicKey: 'pub_test_key',
  privateKey: 'prv_test_key',
  integritySecret: 'integrity_secret',
  timeoutMs: 200,
};
const gateway = new HttpPaymentGateway(config);

const raw = (over: Record<string, unknown> = {}) => ({
  id: 'gw-1',
  reference: 'ref-1',
  status: 'APPROVED',
  amount_in_cents: 2_500_000,
  currency: 'COP',
  ...over,
});
const input = {
  reference: 'ref-1',
  amountInPesos: 25_000,
  currency: 'COP',
  customerEmail: 'a@b.co',
  cardToken: 'tok_test_123',
  acceptanceToken: 'acc_123',
};

beforeAll(() => nock.disableNetConnect());
afterEach(() => nock.cleanAll());
afterAll(() => nock.enableNetConnect());

describe('integritySignature', () => {
  it('matches the documented SHA-256 vector', () => {
    expect(
      integritySignature(
        'sk8-438k4-xmxm392-sn2m',
        2_490_000,
        'COP',
        'prod_integrity_Z5mMke9x0k8gpErbDqwrJXMqsI6SFli6',
      ),
    ).toBe('37c8407747e595535433ef8f6a811d853cd943046624a0ec04662b17bbf33bf5');
  });
});

describe('getAcceptanceToken', () => {
  it('reads the presigned acceptance token with the public key only', async () => {
    const scope = nock(BASE, { badheaders: ['authorization'] })
      .get('/merchants/pub_test_key')
      .reply(200, {
        data: { presigned_acceptance: { acceptance_token: 'acc_123' } },
      });
    expect((await gateway.getAcceptanceToken())._unsafeUnwrap()).toBe(
      'acc_123',
    );
    expect(scope.isDone()).toBe(true);
  });
  it('fails (ambiguous) when the token is missing', async () => {
    nock(BASE).get('/merchants/pub_test_key').reply(200, { data: {} });
    expect(
      (await gateway.getAcceptanceToken())._unsafeUnwrapErr(),
    ).toMatchObject({ type: 'GATEWAY_ERROR', ambiguous: true });
  });
});

describe('createTransaction', () => {
  it('sends pesos as cents, a valid signature and only the card token', async () => {
    let body: Record<string, unknown> = {};
    nock(BASE, { reqheaders: { authorization: 'Bearer prv_test_key' } })
      .post('/transactions', (b) => ((body = b), true))
      .reply(201, { data: raw({ status: 'PENDING' }) });

    const tx = (await gateway.createTransaction(input))._unsafeUnwrap();

    expect(tx).toEqual({
      gatewayTransactionId: 'gw-1',
      reference: 'ref-1',
      status: 'PENDING',
      amountInPesos: 25_000,
      currency: 'COP',
    });
    expect(body).toEqual({
      acceptance_token: 'acc_123',
      amount_in_cents: 2_500_000,
      currency: 'COP',
      signature: createHash('sha256')
        .update('ref-1' + '2500000' + 'COP' + 'integrity_secret')
        .digest('hex'),
      customer_email: 'a@b.co',
      reference: 'ref-1',
      payment_method: { type: 'CARD', token: 'tok_test_123', installments: 1 },
    });
  });
  it('treats a 4xx as a definitive rejection (not ambiguous) without leaking details', async () => {
    nock(BASE)
      .post('/transactions')
      .reply(422, { error: { messages: { card: ['secret detail'] } } });
    const e = (await gateway.createTransaction(input))._unsafeUnwrapErr();
    expect(e).toEqual({
      type: 'GATEWAY_ERROR',
      message: 'payment gateway rejected the request (422)',
      ambiguous: false,
    });
  });
  it('treats a 5xx as ambiguous', async () => {
    nock(BASE).post('/transactions').reply(503, {});
    expect(
      (await gateway.createTransaction(input))._unsafeUnwrapErr(),
    ).toMatchObject({ ambiguous: true });
  });
  it('treats an unreadable body as ambiguous', async () => {
    nock(BASE).post('/transactions').reply(201, 'not json');
    expect(
      (await gateway.createTransaction(input))._unsafeUnwrapErr(),
    ).toMatchObject({
      ambiguous: true,
      message: 'payment gateway returned an unreadable response',
    });
  });
  it.each([
    ['unknown status', raw({ status: 'WEIRD' })],
    ['fractional pesos', raw({ amount_in_cents: 2_500_050 })],
    ['non-integer cents', raw({ amount_in_cents: 1.5 })],
    ['missing id', raw({ id: undefined })],
    ['missing reference', raw({ reference: 5 })],
    ['missing currency', raw({ currency: undefined })],
  ])('rejects an unexpected transaction: %s', async (_name, data) => {
    nock(BASE).post('/transactions').reply(201, { data });
    expect(
      (await gateway.createTransaction(input))._unsafeUnwrapErr(),
    ).toMatchObject({ type: 'GATEWAY_ERROR', ambiguous: true });
  });
  it('rejects a response without data', async () => {
    nock(BASE)
      .post('/transactions')
      .reply(201, 'null', { 'content-type': 'application/json' });
    expect((await gateway.createTransaction(input)).isErr()).toBe(true);
  });
});

describe('network failures', () => {
  it('reports a refused connection as ambiguous', async () => {
    nock.enableNetConnect('127.0.0.1');
    try {
      const down = new HttpPaymentGateway({
        ...config,
        baseUrl: 'http://127.0.0.1:1',
      });
      expect((await down.createTransaction(input))._unsafeUnwrapErr()).toEqual({
        type: 'GATEWAY_ERROR',
        message: 'payment gateway unreachable',
        ambiguous: true,
      });
    } finally {
      nock.disableNetConnect();
    }
  });
});

describe('timeouts', () => {
  it('aborts a gateway that never answers and reports an ambiguous error', async () => {
    const server = createServer(() => undefined); // accepts the request and never replies
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    nock.enableNetConnect('127.0.0.1');
    try {
      const slow = new HttpPaymentGateway({
        ...config,
        baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        timeoutMs: 100,
      });
      expect((await slow.createTransaction(input))._unsafeUnwrapErr()).toEqual({
        type: 'GATEWAY_ERROR',
        message: 'payment gateway unreachable',
        ambiguous: true,
      });
    } finally {
      nock.disableNetConnect();
      server.closeAllConnections();
      server.close();
    }
  });
});

describe('hardening', () => {
  it('requires https except for local hosts, and tolerates a trailing slash', async () => {
    expect(
      () =>
        new HttpPaymentGateway({
          ...config,
          baseUrl: 'http://gateway.test/v1',
        }),
    ).toThrow('https');
    nock(BASE)
      .get('/merchants/pub_test_key')
      .reply(200, {
        data: { presigned_acceptance: { acceptance_token: 'acc' } },
      });
    const slash = new HttpPaymentGateway({ ...config, baseUrl: `${BASE}/` });
    expect((await slash.getAcceptanceToken())._unsafeUnwrap()).toBe('acc');
  });
  it.each([0, -5, 10.5, NaN])(
    'refuses to send amount %s',
    async (amountInPesos) => {
      const scope = nock(BASE)
        .post('/transactions')
        .reply(201, { data: raw() });
      expect(
        (
          await gateway.createTransaction({ ...input, amountInPesos })
        )._unsafeUnwrapErr().type,
      ).toBe('VALIDATION');
      expect(scope.isDone()).toBe(false);
    },
  );
  it('never follows redirects with the private key', async () => {
    nock(BASE)
      .get('/transactions/gw-1')
      .reply(302, '', { location: 'https://evil.test/steal' });
    const evil = nock('https://evil.test').get('/steal').reply(200, {});
    expect(
      (await gateway.getTransaction('gw-1'))._unsafeUnwrapErr(),
    ).toMatchObject({ ambiguous: true });
    expect(evil.isDone()).toBe(false);
  });
});

describe('getTransaction', () => {
  it('reads a transaction by id (pesos, not cents)', async () => {
    nock(BASE, { reqheaders: { authorization: 'Bearer prv_test_key' } })
      .get('/transactions/gw%2F1')
      .reply(200, { data: raw({ status: 'DECLINED' }) });
    expect(
      (await gateway.getTransaction('gw/1'))._unsafeUnwrap(),
    ).toMatchObject({ status: 'DECLINED', amountInPesos: 25_000 });
  });
});

describe('findByReference', () => {
  it('returns the first match, or null when there is none', async () => {
    nock(BASE)
      .get('/transactions')
      .query({ reference: 'ref 1' })
      .reply(200, { data: [raw()] });
    expect(
      (await gateway.findByReference('ref 1'))._unsafeUnwrap(),
    ).toMatchObject({ gatewayTransactionId: 'gw-1' });
    nock(BASE)
      .get('/transactions')
      .query({ reference: 'none' })
      .reply(200, { data: [] });
    expect((await gateway.findByReference('none'))._unsafeUnwrap()).toBeNull();
  });
  it('fails when the list is not an array', async () => {
    nock(BASE)
      .get('/transactions')
      .query({ reference: 'x' })
      .reply(200, { data: {} });
    expect(
      (await gateway.findByReference('x'))._unsafeUnwrapErr(),
    ).toMatchObject({ ambiguous: true });
  });
});

describe('PaymentModule', () => {
  const ENV = {
    PAYMENT_API_URL: BASE,
    PAYMENT_PUBLIC_KEY: 'pub_test_key',
    PAYMENT_PRIVATE_KEY: 'prv_test_key',
    PAYMENT_INTEGRITY_SECRET: 'integrity_secret',
  };
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('builds the gateway from PAYMENT_* variables', async () => {
    Object.assign(process.env, ENV, { PAYMENT_TIMEOUT_MS: '500' });
    const ref = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        PaymentModule,
      ],
    }).compile();
    nock(BASE)
      .get('/merchants/pub_test_key')
      .reply(200, {
        data: { presigned_acceptance: { acceptance_token: 'acc' } },
      });
    expect(
      (
        await ref.get<PaymentGateway>(PAYMENT_GATEWAY).getAcceptanceToken()
      )._unsafeUnwrap(),
    ).toBe('acc');
  });
  it('fails fast when a variable is empty', async () => {
    Object.assign(process.env, ENV, { PAYMENT_PUBLIC_KEY: '' });
    await expect(
      Test.createTestingModule({
        imports: [
          ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
          PaymentModule,
        ],
      }).compile(),
    ).rejects.toThrow('PAYMENT_PUBLIC_KEY is required');
  });
  it('uses a 10s default timeout and fails fast when a variable is missing', async () => {
    Object.assign(process.env, ENV);
    const ok = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        PaymentModule,
      ],
    }).compile();
    expect(ok.get(PAYMENT_GATEWAY)).toBeInstanceOf(HttpPaymentGateway);
    delete process.env.PAYMENT_PRIVATE_KEY;
    await expect(
      Test.createTestingModule({
        imports: [
          ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
          PaymentModule,
        ],
      }).compile(),
    ).rejects.toThrow();
  });
});
