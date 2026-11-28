import { Body, Controller, Get, Module, Post } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { DomainError } from '../../domain/errors';
import { CreateTransactionDto } from './create-transaction.dto';
import {
  configureApp,
  parseTrustProxy,
  type HttpOptions,
} from './configure-app';
import { toHttpException } from './http-error.mapper';
import { RateLimitGuard } from './rate-limit.guard';

const PAN = '4242424242424242';
const CVC = '737';

@Controller()
class TestController {
  @Post('echo')
  echo(@Body() dto: CreateTransactionDto) {
    return { quantity: dto.quantity };
  }
  @Get('boom')
  boom() {
    throw new Error(`database exploded near ${PAN} and key prv_secret`);
  }
  @Get('boom-value')
  boomValue() {
    // eslint-disable-next-line no-throw-literal
    throw `raw ${PAN}`;
  }
  @Get('domain/:type')
  domain() {
    throw toHttpException({ type: 'OUT_OF_STOCK', productId: 'p' });
  }
}

@Module({
  controllers: [TestController],
  providers: [
    { provide: APP_GUARD, useFactory: () => new RateLimitGuard(8, 60_000) },
  ],
})
class TestModule {}

const validBody = () => ({
  idempotencyKey: '22222222-2222-4222-8222-222222222222',
  productId: '11111111-1111-4111-8111-111111111111',
  quantity: 2,
  cardToken: 'tok_test_abc',
  acceptanceToken: 'acc_token',
  personalDataAuthToken: 'pda_token',
  customer: { email: 'a@b.co', fullName: 'Ana', phone: '3001234567' },
  delivery: {
    address: 'Calle 1',
    city: 'Bogota',
    region: 'DC',
    postalCode: '110111',
  },
});

const start = async (options: HttpOptions = {}) => {
  const moduleRef = await Test.createTestingModule({
    imports: [TestModule],
  }).compile();
  const app = moduleRef.createNestApplication();
  configureApp(app, options);
  await app.init();
  return app;
};

describe('HTTP hardening', () => {
  it('sets security headers and never caches responses', async () => {
    const app = await start();
    const res = await request(app.getHttpServer()).get('/domain/x');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['cache-control']).toBe('no-store');
    await app.close();
  });

  it('allows only the configured CORS origin', async () => {
    const app = await start({ corsOrigin: 'http://front.test' });
    const ok = await request(app.getHttpServer())
      .get('/domain/x')
      .set('Origin', 'http://front.test');
    const other = await request(app.getHttpServer())
      .get('/domain/x')
      .set('Origin', 'http://evil.test');
    expect(ok.headers['access-control-allow-origin']).toBe('http://front.test');
    // A static origin is always answered with itself: the browser rejects the mismatch.
    expect(other.headers['access-control-allow-origin']).toBe(
      'http://front.test',
    );
    expect(other.headers['access-control-allow-origin']).not.toBe('*');
    await app.close();
  });

  it('grants no cross-origin access when CORS_ORIGIN is not set', async () => {
    const app = await start();
    const res = await request(app.getHttpServer())
      .get('/domain/x')
      .set('Origin', 'http://front.test');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    await app.close();
  });

  it('throttles repeated requests', async () => {
    const app = await start();
    const statuses: number[] = [];
    for (let i = 0; i < 10; i++)
      statuses.push(
        (await request(app.getHttpServer()).get('/domain/x')).status,
      );
    expect(statuses.slice(0, 8).every((s) => s === 409)).toBe(true);
    expect(statuses.slice(8)).toEqual([429, 429]);
    expect(
      (await request(app.getHttpServer()).get('/domain/x')).headers[
        'retry-after'
      ],
    ).toBeDefined();
    await app.close();
  });
});

describe('proxy and shutdown', () => {
  const hit = (app: Awaited<ReturnType<typeof start>>, client: string) =>
    request(app.getHttpServer())
      .get('/domain/x')
      .set('X-Forwarded-For', client);

  it('without trust proxy every client behind the proxy shares one rate-limit bucket', async () => {
    const app = await start();
    const statuses: number[] = [];
    for (let i = 0; i < 10; i++)
      statuses.push((await hit(app, `10.0.0.${i}`)).status);
    expect(statuses.slice(8)).toEqual([429, 429]);
    await app.close();
  });

  it('with trust proxy each real client gets its own bucket', async () => {
    const app = await start({ trustProxy: 1 });
    const statuses: number[] = [];
    for (let i = 0; i < 10; i++)
      statuses.push((await hit(app, `10.0.0.${i}`)).status);
    expect(statuses.every((s) => s === 409)).toBe(true);
    await app.close();
  });

  it('parses TRUST_PROXY', () => {
    expect(parseTrustProxy()).toBe(false);
    expect(parseTrustProxy('')).toBe(false);
    expect(parseTrustProxy('false')).toBe(false);
    expect(parseTrustProxy('true')).toBe(true);
    expect(parseTrustProxy('2')).toBe(2);
    expect(parseTrustProxy('loopback')).toBe('loopback');
  });

  it('registers shutdown hooks so the DB pool is closed on SIGTERM', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [TestModule],
    }).compile();
    const app = moduleRef.createNestApplication();
    let registered = false;
    const original = app.enableShutdownHooks.bind(app);
    app.enableShutdownHooks = (...args) => {
      registered = true;
      return original(...args);
    };
    configureApp(app);
    expect(registered).toBe(true);
    await app.close();
  });
});

describe('card data contract', () => {
  it('accepts the exact shape with a card token', async () => {
    const app = await start();
    const res = await request(app.getHttpServer())
      .post('/echo')
      .send(validBody());
    expect(res.status).toBe(201);
    await app.close();
  });

  it.each([
    [
      'top-level cardNumber and cvc',
      { ...validBody(), cardNumber: PAN, cvc: CVC },
    ],
    [
      'nested card fields',
      {
        ...validBody(),
        customer: { ...validBody().customer, cardNumber: PAN },
      },
    ],
    [
      'a card object',
      { ...validBody(), card: { number: PAN, cvc: CVC, exp: '12/30' } },
    ],
  ])('rejects %s with 400 and never echoes it back', async (_name, body) => {
    const app = await start();
    const res = await request(app.getHttpServer()).post('/echo').send(body);
    expect(res.status).toBe(400);
    expect(res.text).not.toContain(PAN);
    expect(res.text).not.toContain(CVC);
    await app.close();
  });

  it.each(['acceptanceToken', 'personalDataAuthToken'])(
    'requires %s',
    async (field) => {
      const app = await start();
      const body: Record<string, unknown> = validBody();
      delete body[field];
      const res = await request(app.getHttpServer()).post('/echo').send(body);
      expect(res.status).toBe(400);
      await app.close();
    },
  );

  it('rejects a malformed body', async () => {
    const app = await start();
    const res = await request(app.getHttpServer())
      .post('/echo')
      .send({ quantity: 'two' });
    expect(res.status).toBe(400);
    await app.close();
  });
});

describe('error handling', () => {
  it('turns unknown errors into a generic 500 that leaks nothing', async () => {
    const app = await start();
    const res = await request(app.getHttpServer()).get('/boom');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      statusCode: 500,
      message: 'Internal server error',
    });
    expect(res.text).not.toContain(PAN);
    expect(res.text).not.toContain('prv_secret');
    await app.close();
  });

  it('also handles thrown non-Error values', async () => {
    const app = await start();
    const res = await request(app.getHttpServer()).get('/boom-value');
    expect(res.status).toBe(500);
    expect(res.text).not.toContain(PAN);
    await app.close();
  });

  it('keeps HTTP errors raised by the framework', async () => {
    const app = await start();
    expect((await request(app.getHttpServer()).get('/missing')).status).toBe(
      404,
    );
    await app.close();
  });

  it.each<[DomainError, number, string]>([
    [
      { type: 'VALIDATION', message: 'quantity is wrong' },
      400,
      'quantity is wrong',
    ],
    [
      { type: 'NOT_FOUND', entity: 'Product', id: 'p1' },
      404,
      'Product not found',
    ],
    [{ type: 'OUT_OF_STOCK', productId: 'p1' }, 409, 'Product is out of stock'],
    [{ type: 'CONFLICT', message: 'key reused' }, 409, 'key reused'],
    [
      {
        type: 'GATEWAY_ERROR',
        message: 'key prv_secret rejected (401)',
        ambiguous: false,
      },
      502,
      'Payment gateway error',
    ],
    [{ type: 'PERSISTENCE_ERROR' }, 500, 'Internal server error'],
  ])('maps %j to %i without leaking internals', (error, status, message) => {
    const http = toHttpException(error);
    expect(http.getStatus()).toBe(status);
    expect(JSON.stringify(http.getResponse())).toContain(message);
    expect(JSON.stringify(http.getResponse())).not.toContain('prv_secret');
  });
});

describe('RateLimitGuard pruning', () => {
  const ctx = (ip: string) =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ ip }),
        getResponse: () => ({ setHeader: () => undefined }),
      }),
    }) as never;

  it('scans for expired windows at most once per window, not for every new client', () => {
    let now = 0;
    const guard = new RateLimitGuard(5, 1000, () => now);
    const has = (k: string) =>
      (guard as unknown as { windows: Map<string, unknown> }).windows.has(k);
    guard.canActivate(ctx('a')); // prune ran at t=0
    now = 900;
    guard.canActivate(ctx('f')); // f expires at 1900
    now = 1000;
    guard.canActivate(ctx('x')); // prune runs: a is gone, f is still valid
    expect(has('a')).toBe(false);
    expect(has('f')).toBe(true);
    now = 1900;
    guard.canActivate(ctx('z')); // f is expired, but the last prune was under a window ago
    expect(has('f')).toBe(true);
    now = 2000;
    guard.canActivate(ctx('w')); // next prune
    expect(has('f')).toBe(false);
  });
});

describe('RateLimitGuard window', () => {
  const ctx = (ip: string) =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ ip }),
        getResponse: () => ({ setHeader: () => undefined }),
      }),
    }) as never;

  it('limits per IP, resets after the window and forgets expired clients', () => {
    let now = 0;
    const guard = new RateLimitGuard(2, 1000, () => now);
    expect(guard.canActivate(ctx('a'))).toBe(true);
    expect(guard.canActivate(ctx('a'))).toBe(true);
    expect(() => guard.canActivate(ctx('a'))).toThrow('Too many requests');
    expect(guard.canActivate(ctx('b'))).toBe(true); // another client is unaffected
    now = 1000;
    expect(guard.canActivate(ctx('a'))).toBe(true); // new window
    expect(
      (guard as unknown as { windows: Map<string, unknown> }).windows.has('b'),
    ).toBe(false); // pruned
  });

  it('copes with a missing client IP', () => {
    const guard = new RateLimitGuard(1);
    const noIp = {
      switchToHttp: () => ({ getRequest: () => ({}), getResponse: () => ({}) }),
    } as never;
    expect(guard.canActivate(noIp)).toBe(true);
  });
});
