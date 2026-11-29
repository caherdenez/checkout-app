import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash } from 'node:crypto';
import nock from 'nock';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/infrastructure/http/configure-app';
import { setupSwagger } from '../src/infrastructure/http/setup-swagger';
import { seedProducts } from '../src/infrastructure/persistence/seed-data';
import { customers, products } from '../src/infrastructure/persistence/schema';
import { openTestDb } from './test-db';

/**
 * The whole application, as deployed: AppModule, real composition, real PostgreSQL (migrated test
 * database) and the real payment adapter. Only the network edge is simulated: the gateway is
 * answered by nock at the HTTP level, so URLs, headers, signature and amounts are all exercised.
 */
const GATEWAY = 'https://gateway.e2e.test/v1';
const INTEGRITY = 'e2e-integrity-secret';
const KEY_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const KEY_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const KEYBOARD = seedProducts[0]; // 329.000 COP, stock 25
const STAND = seedProducts[3]; // stock 3

const saved = { ...process.env };
let app: INestApplication;
let http: ReturnType<typeof request>;
let closeDb: () => Promise<void>;
let db: Awaited<ReturnType<typeof openTestDb>>['db'];

const purchase = (over: Record<string, unknown> = {}) => ({
  idempotencyKey: KEY_A,
  productId: KEYBOARD.id,
  quantity: 2,
  cardToken: 'tok_e2e_card',
  acceptanceToken: 'acc_e2e',
  personalDataAuthToken: 'pda_e2e',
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
const TOTAL = KEYBOARD.priceInPesos * 2 + 3_000 + 8_000; // product x2 + base fee + delivery fee

const gatewayAnswer = (
  reference: string,
  status: string,
  id = 'gw-1',
  pesos = TOTAL,
) => ({
  data: {
    id,
    reference,
    status,
    amount_in_cents: pesos * 100,
    currency: 'COP',
  },
});
const stockOf = async (id: string) =>
  (await http.get(`/products/${id}`)).body.stock as number;

beforeAll(async () => {
  const test = await openTestDb(); // migrated, empty database
  db = test.db;
  closeDb = test.close;
  await db.insert(products).values(seedProducts);
  Object.assign(process.env, {
    DATABASE_URL: test.url,
    PAYMENT_API_URL: GATEWAY,
    PAYMENT_PUBLIC_KEY: 'pub_e2e',
    PAYMENT_PRIVATE_KEY: 'prv_e2e',
    PAYMENT_INTEGRITY_SECRET: INTEGRITY,
    ACCESS_KEY_SECRET: 'e2e-access-key-secret-0123456789abcdef',
  });
  nock.disableNetConnect();
  nock.enableNetConnect('127.0.0.1'); // supertest talks to the app over loopback
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = moduleRef.createNestApplication();
  configureApp(app);
  setupSwagger(app);
  await app.init();
  http = request(app.getHttpServer());
});

afterAll(async () => {
  await app.close();
  await closeDb();
  nock.cleanAll();
  nock.enableNetConnect();
  process.env = saved;
});
afterEach(() => nock.cleanAll());

describe('checkout, end to end', () => {
  it('is up and ready, and documents itself', async () => {
    expect((await http.get('/health')).body).toEqual({ status: 'ok' });
    expect((await http.get('/ready')).body).toEqual({ status: 'ready' });
    expect((await http.get('/docs-json')).body.info.title).toBe('Checkout API');
  });

  it('lists the seeded catalog with its stock', async () => {
    const res = await http.get('/products');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(seedProducts.length);
    expect(await stockOf(KEYBOARD.id)).toBe(KEYBOARD.stock);
  });

  it('reads the two contracts to accept from the gateway', async () => {
    nock(GATEWAY, { reqheaders: { 'x-merchant-public-key': 'pub_e2e' } })
      .get('/merchants/info')
      .reply(200, {
        data: {
          presigned_acceptance: {
            acceptance_token: 'acc_e2e',
            permalink: 'https://terms.test/a',
          },
          presigned_personal_data_auth: {
            acceptance_token: 'pda_e2e',
            permalink: 'https://terms.test/b',
          },
        },
      });
    const res = await http.get('/payment/terms');
    expect(res.status).toBe(200);
    expect(res.body.terms).toEqual({
      token: 'acc_e2e',
      permalink: 'https://terms.test/a',
    });
    expect(res.body.personalDataAuth.token).toBe('pda_e2e');
  });

  describe('an approved payment', () => {
    let id: string;
    let accessKey: string;
    let customerId: string;

    it('creates it: reserves stock, charges the gateway correctly, returns an access key', async () => {
      let sent: Record<string, unknown> = {};
      nock(GATEWAY, { reqheaders: { authorization: 'Bearer prv_e2e' } })
        .post('/transactions', (b) => ((sent = b), true))
        .reply(201, gatewayAnswer(KEY_A, 'PENDING'));

      const res = await http.post('/transactions').send(purchase());

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        status: 'PENDING',
        reference: KEY_A,
        quantity: 2,
        subtotalInPesos: KEYBOARD.priceInPesos * 2,
        totalInPesos: TOTAL,
      });
      expect(sent).toMatchObject({
        amount_in_cents: TOTAL * 100, // pesos in our domain, cents only at the gateway
        currency: 'COP',
        reference: KEY_A,
        acceptance_token: 'acc_e2e',
        accept_personal_auth: 'pda_e2e',
        payment_method: {
          type: 'CARD',
          token: 'tok_e2e_card',
          installments: 1,
        },
        signature: createHash('sha256')
          .update(`${KEY_A}${TOTAL * 100}COP${INTEGRITY}`)
          .digest('hex'),
      });
      expect(JSON.stringify(sent)).not.toMatch(/4242|cvc|cardNumber/i); // only the card token travels
      ({ id, accessKey, customerId } = res.body);
      expect(accessKey).toContain(id);
      expect(await stockOf(KEYBOARD.id)).toBe(KEYBOARD.stock - 2); // reserved
    });

    it('refuses to show it without the access key', async () => {
      expect((await http.get(`/transactions/${id}`)).status).toBe(401);
      expect((await http.get(`/customers/${customerId}`)).status).toBe(401);
    });

    it('a retry returns the same purchase and does not charge again', async () => {
      const res = await http.post('/transactions').send(purchase()); // no gateway mock: it must not call it
      expect(res.status).toBe(200);
      expect(res.body.id).toBe(id);
      expect(res.body.accessKey).toBe(accessKey);
      expect(await stockOf(KEYBOARD.id)).toBe(KEYBOARD.stock - 2);
    });

    it('reusing the key for something else is a conflict', async () => {
      const res = await http
        .post('/transactions')
        .send(purchase({ quantity: 5 }));
      expect(res.status).toBe(409);
    });

    it('is approved when the gateway says so, once, and the delivery is confirmed', async () => {
      nock(GATEWAY)
        .get('/transactions/gw-1')
        .reply(200, gatewayAnswer(KEY_A, 'APPROVED'));
      const approved = await http
        .post(`/transactions/${id}/sync`)
        .set('x-access-key', accessKey);
      expect(approved.status).toBe(200);
      expect(approved.body.status).toBe('APPROVED');

      // final: asking again needs no gateway (none mocked) and changes nothing
      const again = await http
        .post(`/transactions/${id}/sync`)
        .set('x-access-key', accessKey);
      expect(again.body.status).toBe('APPROVED');
      expect(await stockOf(KEYBOARD.id)).toBe(KEYBOARD.stock - 2);

      const delivery = await http
        .get(`/deliveries/${id}`)
        .set('x-access-key', accessKey);
      expect(delivery.body).toMatchObject({
        status: 'CONFIRMED',
        city: 'Bogota',
        transactionId: id,
      });
      const customer = await http
        .get(`/customers/${customerId}`)
        .set('x-access-key', accessKey);
      expect(customer.body).toMatchObject({
        email: 'ana@example.com',
        fullName: 'Ana Perez',
      });
    });
  });

  describe('a declined payment', () => {
    it('gives the stock back and is a normal response', async () => {
      const before = await stockOf(KEYBOARD.id);
      nock(GATEWAY)
        .post('/transactions')
        .reply(
          201,
          gatewayAnswer(
            KEY_B,
            'DECLINED',
            'gw-2',
            KEYBOARD.priceInPesos + 3_000 + 8_000,
          ),
        );
      const res = await http
        .post('/transactions')
        .send(purchase({ idempotencyKey: KEY_B, quantity: 1 }));
      expect(res.status).toBe(201);
      expect(res.body.status).toBe('DECLINED');
      expect(await stockOf(KEYBOARD.id)).toBe(before);
    });
  });

  describe('failures', () => {
    it('more units than the stock: 409, nothing reserved, no personal data stored', async () => {
      const res = await http.post('/transactions').send(
        purchase({
          idempotencyKey: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          productId: STAND.id,
          quantity: STAND.stock + 1,
          customer: {
            email: 'ghost@example.com',
            fullName: 'Ghost',
            phone: '3000000000',
          },
        }),
      );
      expect(res.status).toBe(409);
      expect(await stockOf(STAND.id)).toBe(STAND.stock);
      const stored = (await db.select().from(customers)).filter(
        (c) => c.email === 'ghost@example.com',
      );
      expect(stored).toEqual([]);
    });

    it('a gateway that rejects the request: 502 and the stock comes back', async () => {
      nock(GATEWAY)
        .post('/transactions')
        .reply(422, { error: { type: 'INPUT_VALIDATION_ERROR' } });
      const res = await http.post('/transactions').send(
        purchase({
          idempotencyKey: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          productId: STAND.id,
          quantity: 1,
        }),
      );
      expect(res.status).toBe(502);
      expect(res.body.message).toBe('Payment gateway error');
      expect(res.body.code).toBe('GATEWAY_REJECTED');
      expect(await stockOf(STAND.id)).toBe(STAND.stock);
    });

    it('card data in the body is refused', async () => {
      const res = await http
        .post('/transactions')
        .send({ ...purchase(), cardNumber: '4242424242424242', cvc: '737' });
      expect(res.status).toBe(400);
      expect(res.text).not.toContain('4242424242424242');
    });

    it('unknown and malformed ids are 404, never a 500', async () => {
      expect((await http.get('/products/not-a-uuid')).status).toBe(404);
      expect(
        (await http.get('/products/99999999-9999-4999-8999-999999999999'))
          .status,
      ).toBe(404);
    });
  });
});
