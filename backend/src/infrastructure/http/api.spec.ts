import type { INestApplication } from '@nestjs/common';
import { errAsync, okAsync } from 'neverthrow';
import request from 'supertest';
import { PRODUCT_ID, createHttpApp } from '../../../test/http-app';
import type { World } from '../../../test/fakes/in-memory';
import type { FakeGateway } from '../../../test/fakes/in-memory';
import { DomainError } from '../../domain/errors';

const KEY = '22222222-2222-4222-8222-222222222222';
const MISSING = '99999999-9999-4999-8999-999999999999';

const body = (over: Record<string, unknown> = {}) => ({
  idempotencyKey: KEY,
  productId: PRODUCT_ID,
  quantity: 2,
  cardToken: 'tok_test_abc',
  acceptanceToken: 'acc_token',
  personalDataAuthToken: 'pda_token',
  customer: {
    email: 'ana@example.com',
    fullName: 'Ana Perez',
    phone: '3001234567',
  },
  delivery: {
    address: 'Calle 1 # 2-3',
    city: 'Bogota',
    region: 'Cundinamarca',
    postalCode: '110111',
  },
  ...over,
});

let app: INestApplication;
let world: World;
let gateway: FakeGateway;
let http: ReturnType<typeof request>;

beforeEach(async () => {
  ({ app, world, gateway } = await createHttpApp());
  http = request(app.getHttpServer());
});
afterEach(() => app.close());

const stock = () => world.products.get(PRODUCT_ID)!.stock;

describe('GET /health', () => {
  it('reports the service is up', async () => {
    const res = await http.get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});

describe('products', () => {
  it('lists the catalog with its stock', async () => {
    const res = await http.get('/products');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      {
        id: PRODUCT_ID,
        name: 'Keyboard',
        description: 'Compact keyboard',
        priceInPesos: 100_000,
        stock: 5,
        imageUrl: 'https://img.test/k.png',
      },
    ]);
  });
  it('gets one product', async () => {
    expect((await http.get(`/products/${PRODUCT_ID}`)).body.name).toBe(
      'Keyboard',
    );
  });
  it('unknown and malformed ids both answer 404 (a malformed id never reaches the database)', async () => {
    expect((await http.get(`/products/${MISSING}`)).status).toBe(404);
    const malformed = await http.get('/products/not-a-uuid');
    expect(malformed.status).toBe(404);
    expect(malformed.body.message).toBe('Not found');
  });
});

describe('GET /payment/terms', () => {
  it('returns both contracts to show the customer', async () => {
    const res = await http.get('/payment/terms');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      terms: { token: 'acc_token', permalink: 'https://terms.test/a' },
      personalDataAuth: {
        token: 'pda_token',
        permalink: 'https://terms.test/b',
      },
    });
  });
  it('answers 502 when the gateway cannot provide them', async () => {
    gateway.terms = errAsync(
      DomainError.gateway('payment gateway unreachable', true),
    );
    const res = await http.get('/payment/terms');
    expect(res.status).toBe(502);
    expect(res.body.message).toBe('Payment gateway error');
  });
});

describe('POST /transactions', () => {
  it('creates a PENDING payment, reserves the stock and exposes only public fields', async () => {
    const res = await http.post('/transactions').send(body());
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: 'PENDING',
      reference: KEY,
      quantity: 2,
      subtotalInPesos: 200_000,
      baseFeeInPesos: 3_000,
      deliveryFeeInPesos: 8_000,
      totalInPesos: 211_000,
    });
    expect(res.body).not.toHaveProperty('gatewayTransactionId');
    expect(res.body).not.toHaveProperty('syncAttempts');
    expect(stock()).toBe(3);
  });

  it('a retry with the same idempotency key returns the same transaction and charges once', async () => {
    const first = await http.post('/transactions').send(body());
    const again = await http.post('/transactions').send(body());
    expect(again.body.id).toBe(first.body.id);
    expect(gateway.calls.filter((c) => c === 'create')).toHaveLength(1);
    expect(stock()).toBe(3);
  });

  it('reusing an idempotency key for a different purchase answers 409', async () => {
    await http.post('/transactions').send(body());
    const res = await http.post('/transactions').send(body({ quantity: 3 }));
    expect(res.status).toBe(409);
    expect(stock()).toBe(3);
  });

  it('a declined payment is a normal response, not an HTTP error', async () => {
    gateway.create = (i) =>
      okAsync({
        gatewayTransactionId: 'gw-1',
        reference: i.reference,
        status: 'DECLINED',
        amountInPesos: i.amountInPesos,
        currency: 'COP',
      });
    const res = await http.post('/transactions').send(body());
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('DECLINED');
    expect(stock()).toBe(5);
  });

  it.each([
    ['an invalid quantity', body({ quantity: 0 }), 400],
    ['a malformed product id', body({ productId: 'nope' }), 400],
    ['an unknown product', body({ productId: MISSING }), 404],
    ['more units than the stock', body({ quantity: 6 }), 409],
  ])(
    'answers %s with %i and creates nothing',
    async (_name, payload, status) => {
      const res = await http.post('/transactions').send(payload);
      expect(res.status).toBe(status);
      expect(world.transactions.size).toBe(0);
      expect(stock()).toBe(5);
    },
  );

  it('a definitive gateway rejection answers 502 and gives the stock back', async () => {
    gateway.create = () => errAsync(DomainError.gateway('rejected (422)'));
    const res = await http.post('/transactions').send(body());
    expect(res.status).toBe(502);
    expect(stock()).toBe(5);
  });

  it('refuses card data in the body', async () => {
    const res = await http
      .post('/transactions')
      .send({ ...body(), cardNumber: '4242424242424242', cvc: '737' });
    expect(res.status).toBe(400);
    expect(res.text).not.toContain('4242424242424242');
    expect(world.transactions.size).toBe(0);
  });
});

describe('GET /transactions/:id', () => {
  const place = async () =>
    (await http.post('/transactions').send(body())).body.id as string;

  it('syncs a PENDING payment with the gateway and returns the approval', async () => {
    const id = await place();
    gateway.get = () =>
      okAsync({
        gatewayTransactionId: 'gw-1',
        reference: KEY,
        status: 'APPROVED',
        amountInPesos: 211_000,
        currency: 'COP',
      });
    const res = await http.get(`/transactions/${id}`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('APPROVED');
    expect(stock()).toBe(3); // the product page shows the updated stock
  });

  it('keeps answering the same once it is final', async () => {
    const id = await place();
    gateway.get = () =>
      okAsync({
        gatewayTransactionId: 'gw-1',
        reference: KEY,
        status: 'DECLINED',
        amountInPesos: 211_000,
        currency: 'COP',
      });
    await http.get(`/transactions/${id}`);
    const again = await http.get(`/transactions/${id}`);
    expect(again.body.status).toBe('DECLINED');
    expect(stock()).toBe(5);
  });

  it('answers 404 for unknown and malformed ids', async () => {
    expect((await http.get(`/transactions/${MISSING}`)).status).toBe(404);
    expect((await http.get('/transactions/x')).status).toBe(404);
  });
});

describe('customers and deliveries', () => {
  it('exposes the customer and delivery created by a payment', async () => {
    const tx = (await http.post('/transactions').send(body())).body;
    const customer = await http.get(`/customers/${tx.customerId}`);
    expect(customer.body).toEqual({
      id: tx.customerId,
      email: 'ana@example.com',
      fullName: 'Ana Perez',
      phone: '3001234567',
    });
    const deliveryId = [...world.deliveries.values()][0].id;
    const delivery = await http.get(`/deliveries/${deliveryId}`);
    expect(delivery.body).toMatchObject({
      transactionId: tx.id,
      city: 'Bogota',
      status: 'PENDING',
    });
  });
  it('answers 404 for unknown and malformed ids', async () => {
    for (const path of [
      `/customers/${MISSING}`,
      '/customers/x',
      `/deliveries/${MISSING}`,
      '/deliveries/x',
    ]) {
      expect((await http.get(path)).status).toBe(404);
    }
  });
});

describe('Swagger', () => {
  it('documents every endpoint', async () => {
    const res = await http.get('/docs-json');
    expect(res.status).toBe(200);
    expect(Object.keys(res.body.paths).sort()).toEqual(
      [
        '/customers/{id}',
        '/deliveries/{id}',
        '/health',
        '/payment/terms',
        '/products',
        '/products/{id}',
        '/transactions',
        '/transactions/{id}',
      ].sort(),
    );
    const props = res.body.components.schemas.CreateTransactionDto.properties;
    expect(Object.keys(props)).toEqual(
      expect.arrayContaining([
        'cardToken',
        'acceptanceToken',
        'personalDataAuthToken',
      ]),
    );
    // card data is not a field anywhere in the contract (the descriptions may mention it)
    expect(Object.keys(props).join()).not.toMatch(
      /card(Number|Holder)|cvc|pan/i,
    );
  });
  it('serves the UI at /docs with a relaxed CSP that does not leak to the API routes', async () => {
    const docs = await http.get('/docs');
    expect(docs.status).toBe(200);
    expect(docs.headers['content-security-policy']).toContain(
      "script-src 'self' 'unsafe-inline'",
    );
    const api = await http.get('/products');
    // API routes keep Helmet's strict policy: no inline scripts
    expect(api.headers['content-security-policy']).toContain(
      "script-src 'self';",
    );
    expect(api.headers['content-security-policy']).not.toContain(
      "script-src 'self' 'unsafe-inline'",
    );
  });
});
