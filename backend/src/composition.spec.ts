import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { openTestDb } from '../test/test-db';
import { CreateTransaction } from './application/use-cases/create-transaction';
import { GetProducts } from './application/use-cases/queries';
import { SyncTransactionStatus } from './application/use-cases/sync-transaction-status';
import { CompositionModule } from './composition.module';

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

const compile = () =>
  Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
      CompositionModule,
    ],
  }).compile();

describe('composition root', () => {
  beforeEach(async () => {
    const { url, close } = await openTestDb();
    await close();
    Object.assign(process.env, {
      DATABASE_URL: url,
      PAYMENT_API_URL: 'https://gateway.test/v1',
      PAYMENT_PUBLIC_KEY: 'pub',
      PAYMENT_PRIVATE_KEY: 'prv',
      PAYMENT_INTEGRITY_SECRET: 'secret',
    });
  });

  it('wires the use cases to the real adapters', async () => {
    const ref = await compile();
    expect((await ref.get(GetProducts).execute()).isOk()).toBe(true);
    const invalid = await ref.get(CreateTransaction).execute({} as never);
    expect(invalid._unsafeUnwrapErr().type).toBe('VALIDATION');
    const missing = await ref
      .get(SyncTransactionStatus)
      .execute('99999999-9999-4999-8999-999999999999');
    expect(missing._unsafeUnwrapErr().type).toBe('NOT_FOUND');
    await ref.close();
  });

  it.each(['BASE_FEE_IN_PESOS', 'DELIVERY_FEE_IN_PESOS'])(
    'rejects an invalid %s at boot',
    async (key) => {
      process.env[key] = '-5';
      await expect(compile()).rejects.toThrow(
        `${key} must be a non-negative integer`,
      );
    },
  );

  it('accepts configured fees', async () => {
    Object.assign(process.env, {
      BASE_FEE_IN_PESOS: '1000',
      DELIVERY_FEE_IN_PESOS: '0',
    });
    const ref = await compile();
    expect(ref.get(CreateTransaction)).toBeInstanceOf(CreateTransaction);
    await ref.close();
  });
});
