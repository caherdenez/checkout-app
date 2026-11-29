import type { INestApplication } from '@nestjs/common';
import { errAsync, okAsync } from 'neverthrow';
import request from 'supertest';
import {
  ACCESS_SECRET,
  PRODUCT_ID,
  createHttpApp,
} from '../../../test/http-app';
import { AccessKeys } from './access-keys';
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
let readiness: { ready: boolean };
let http: ReturnType<typeof request>;

beforeEach(async () => {
  ({ app, world, gateway, readiness } = await createHttpApp());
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

  it('the bare host points to the docs instead of a 404, with the strict API headers', async () => {
    const res = await http.get('/');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      name: 'Checkout API',
      docs: '/docs',
      health: '/health',
    });
    // Helmet's strict policy, not the relaxed one Swagger UI needs (no inline scripts).
    expect(res.headers['content-security-policy']).toContain(
      "script-src 'self';",
    );
  });
});

describe('GET /ready', () => {
  it('is ready when the database answers', async () => {
    const res = await http.get('/ready');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ready' });
  });
  it('answers 503 when it is not ready, while /health still says the process is alive', async () => {
    readiness.ready = false;
    const res = await http.get('/ready');
    expect(res.status).toBe(503);
    expect(res.body.message).toBe('Not ready');
    expect((await http.get('/health')).status).toBe(200);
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

describe('GET /quote', () => {
  it('prices a purchase with the same amounts the payment will use', async () => {
    const quote = await http
      .get('/quote')
      .query({ productId: PRODUCT_ID, quantity: 2 });
    expect(quote.status).toBe(200);
    expect(quote.body).toEqual({
      productId: PRODUCT_ID,
      quantity: 2,
      unitPriceInPesos: 100_000,
      subtotalInPesos: 200_000,
      baseFeeInPesos: 3_000,
      deliveryFeeInPesos: 8_000,
      totalInPesos: 211_000,
    });
    const created = await http.post('/transactions').send(body());
    expect(created.body.totalInPesos).toBe(quote.body.totalInPesos); // the summary equals the charge
    expect(world.products.get(PRODUCT_ID)!.stock).toBe(3); // only the purchase reserved, not the quote
  });
  it.each([
    ['a malformed product id', { productId: 'x', quantity: 1 }, 400],
    ['a missing quantity', { productId: PRODUCT_ID }, 400],
    ['a non numeric quantity', { productId: PRODUCT_ID, quantity: 'two' }, 400],
    ['more than the stock', { productId: PRODUCT_ID, quantity: 6 }, 409],
    ['an unknown product', { productId: MISSING, quantity: 1 }, 404],
  ])('answers %s with %i', async (_name, query, status) => {
    expect((await http.get('/quote').query(query)).status).toBe(status);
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
    expect(first.status).toBe(201); // created
    expect(again.status).toBe(200); // nothing was created: same purchase, same access key
    expect(again.body).toEqual(first.body);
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
    expect(res.body.code).toBe('GATEWAY_REJECTED');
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

describe('GET /transactions/recover', () => {
  it('returns the purchase and its access key to whoever holds the idempotency key', async () => {
    const created = await http.post('/transactions').send(body());
    const res = await http
      .get('/transactions/recover')
      .set('x-idempotency-key', KEY);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(created.body);
  });

  it('answers 404 for an unknown or malformed key, and without a key', async () => {
    for (const key of [MISSING, 'nope']) {
      const res = await http
        .get('/transactions/recover')
        .set('x-idempotency-key', key);
      expect(res.status).toBe(404);
    }
    expect((await http.get('/transactions/recover')).status).toBe(404);
  });
});

describe('transactions/:id', () => {
  const place = async () => {
    const res = await http.post('/transactions').send(body());
    return { id: res.body.id as string, key: res.body.accessKey as string };
  };
  const approved = () =>
    okAsync({
      gatewayTransactionId: 'gw-1',
      reference: KEY,
      status: 'APPROVED' as const,
      amountInPesos: 211_000,
      currency: 'COP',
    });

  it('POST sync reconciles a PENDING payment with the gateway and returns the approval', async () => {
    const { id, key } = await place();
    gateway.get = approved;
    const res = await http
      .post(`/transactions/${id}/sync`)
      .set('x-access-key', key);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('APPROVED');
    expect(res.body).not.toHaveProperty('accessKey');
    expect(stock()).toBe(3); // the product page shows the updated stock
  });

  it('keeps answering the same once it is final', async () => {
    const { id, key } = await place();
    gateway.get = () =>
      okAsync({
        gatewayTransactionId: 'gw-1',
        reference: KEY,
        status: 'DECLINED',
        amountInPesos: 211_000,
        currency: 'COP',
      });
    await http.post(`/transactions/${id}/sync`).set('x-access-key', key);
    const again = await http
      .post(`/transactions/${id}/sync`)
      .set('x-access-key', key);
    expect(again.body.status).toBe('DECLINED');
    expect(stock()).toBe(5);
  });

  it('GET is a pure read: it never asks the gateway nor changes a PENDING payment', async () => {
    const { id, key } = await place();
    gateway.get = approved;
    gateway.calls.length = 0;
    const res = await http.get(`/transactions/${id}`).set('x-access-key', key);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('PENDING');
    expect(gateway.calls).toEqual([]);
  });

  it('POST sync needs the access key of that purchase', async () => {
    const { id } = await place();
    expect((await http.post(`/transactions/${id}/sync`)).status).toBe(401);
    const other = new AccessKeys(ACCESS_SECRET).issue(MISSING);
    expect(
      (await http.post(`/transactions/${id}/sync`).set('x-access-key', other))
        .status,
    ).toBe(404);
  });

  it('requires a valid access key: none, forged and another purchase never see the data', async () => {
    const { id, key } = await place();
    const other = new AccessKeys(ACCESS_SECRET).issue(MISSING);
    const forged = `${id}.${'A'.repeat(43)}`;
    expect((await http.get(`/transactions/${id}`)).status).toBe(401);
    expect(
      (await http.get(`/transactions/${id}`).set('x-access-key', 'garbage'))
        .status,
    ).toBe(401);
    expect(
      (await http.get(`/transactions/${id}`).set('x-access-key', forged))
        .status,
    ).toBe(401);
    expect(
      (await http.get(`/transactions/${id}`).set('x-access-key', `${key}x`))
        .status,
    ).toBe(401);
    // a genuine key, but for a different purchase: indistinguishable from "not found"
    const res = await http
      .get(`/transactions/${id}`)
      .set('x-access-key', other);
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Not found');
  });

  it('answers 404 for unknown and malformed ids, even with a valid key', async () => {
    const { key } = await place();
    expect(
      (await http.get(`/transactions/${MISSING}`).set('x-access-key', key))
        .status,
    ).toBe(404);
    expect(
      (await http.get('/transactions/x').set('x-access-key', key)).status,
    ).toBe(404);
  });
});

describe('access key', () => {
  it('is returned when a payment is created, and a retry returns the same one', async () => {
    const first = await http.post('/transactions').send(body());
    const again = await http.post('/transactions').send(body());
    expect(first.body.accessKey).toEqual(
      expect.stringMatching(new RegExp(`^${first.body.id}\\.`)),
    );
    expect(again.body.accessKey).toBe(first.body.accessKey);
  });
  it('is not handed to someone who reuses the idempotency key for another purchase', async () => {
    await http.post('/transactions').send(body());
    const res = await http.post('/transactions').send(body({ quantity: 3 }));
    expect(res.status).toBe(409);
    expect(res.body).not.toHaveProperty('accessKey');
  });
});

describe('customers and deliveries', () => {
  const buy = async () => (await http.post('/transactions').send(body())).body;

  it('are returned to the holder of the purchase key (the delivery has its transaction id)', async () => {
    const tx = await buy();
    const customer = await http
      .get(`/customers/${tx.customerId}`)
      .set('x-access-key', tx.accessKey);
    expect(customer.body).toEqual({
      id: tx.customerId,
      email: 'ana@example.com',
      fullName: 'Ana Perez',
      phone: '3001234567',
    });
    const delivery = await http
      .get(`/deliveries/${tx.id}`)
      .set('x-access-key', tx.accessKey);
    expect(delivery.body).toMatchObject({
      id: tx.id,
      transactionId: tx.id,
      city: 'Bogota',
      status: 'PENDING',
    });
  });

  it('are refused without a key and with an invalid one', async () => {
    const tx = await buy();
    for (const path of [
      `/customers/${tx.customerId}`,
      `/deliveries/${tx.id}`,
    ]) {
      expect((await http.get(path)).status).toBe(401);
      expect((await http.get(path).set('x-access-key', 'nope')).status).toBe(
        401,
      );
    }
  });

  it("never reveal another customer's data, even with a valid key of another purchase", async () => {
    const mine = await buy();
    const theirs = await http
      .post('/transactions')
      .send(
        body({
          idempotencyKey: '55555555-5555-4555-8555-555555555555',
          customer: {
            email: 'luis@example.com',
            fullName: 'Luis Gomez',
            phone: '3115556666',
          },
        }),
      )
      .then((r) => r.body);
    expect(theirs.customerId).not.toBe(mine.customerId);
    for (const path of [
      `/customers/${theirs.customerId}`,
      `/deliveries/${theirs.id}`,
    ]) {
      const res = await http.get(path).set('x-access-key', mine.accessKey);
      expect(res.status).toBe(404);
      expect(res.text).not.toContain('Luis');
    }
  });

  it('answer 404 for unknown and malformed ids', async () => {
    const tx = await buy();
    for (const path of [
      `/customers/${MISSING}`,
      '/customers/x',
      `/deliveries/${MISSING}`,
      '/deliveries/x',
    ]) {
      expect(
        (await http.get(path).set('x-access-key', tx.accessKey)).status,
      ).toBe(404);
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
        '/ready',
        '/products/{id}',
        '/quote',
        '/transactions',
        '/transactions/recover',
        '/transactions/{id}',
        '/transactions/{id}/sync',
      ].sort(),
    );
    const props = res.body.components.schemas.CreateTransactionDto.properties;
    expect(res.body.components.securitySchemes['checkout-key']).toMatchObject({
      type: 'apiKey',
      in: 'header',
      name: 'x-access-key',
    });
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
