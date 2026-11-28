import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AccessKeys } from './access-keys';
import { HttpModule } from './http.module';

const SECRET = 'a-long-enough-secret-for-the-tests-0123456789';
const TX = '11111111-1111-4111-8111-111111111111';

describe('AccessKeys', () => {
  const keys = new AccessKeys(SECRET);

  it('issues a key that verifies to its transaction, and is stable for the same one', () => {
    const key = keys.issue(TX);
    expect(keys.verify(key)).toBe(TX);
    expect(keys.issue(TX)).toBe(key);
    expect(keys.issue('22222222-2222-4222-8222-222222222222')).not.toBe(key);
  });

  it.each([
    ['not a string', undefined],
    ['a number', 42],
    ['an empty string', ''],
    ['no signature', TX],
    ['only a dot', '.'],
    ['an empty signature', `${TX}.`],
    ['a wrong signature', `${TX}.${'x'.repeat(43)}`],
    ['a shorter signature', `${TX}.abc`],
  ])('rejects %s', (_name, key) => {
    expect(keys.verify(key)).toBeNull();
  });

  it('rejects a key issued for another transaction id or with another secret', () => {
    const key = keys.issue(TX);
    const swapped = `22222222-2222-4222-8222-222222222222.${key.split('.')[1]}`;
    expect(keys.verify(swapped)).toBeNull();
    expect(
      new AccessKeys('another-secret-that-is-also-long-enough-123').verify(key),
    ).toBeNull();
  });

  it('refuses a short secret', () => {
    expect(() => new AccessKeys('short')).toThrow('at least 32 characters');
  });
});

describe('ACCESS_KEY_SECRET at boot', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });
  const compile = () =>
    Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        HttpModule,
      ],
    }).compile();

  it.each([undefined, '', 'too-short'])(
    'fails to start with ACCESS_KEY_SECRET=%s',
    async (value) => {
      Object.assign(process.env, {
        DATABASE_URL: 'postgresql://x:y@localhost:1/z',
        PAYMENT_API_URL: 'https://gateway.test/v1',
        PAYMENT_PUBLIC_KEY: 'p',
        PAYMENT_PRIVATE_KEY: 'q',
        PAYMENT_INTEGRITY_SECRET: 's',
      });
      if (value === undefined) delete process.env.ACCESS_KEY_SECRET;
      else process.env.ACCESS_KEY_SECRET = value;
      await expect(compile()).rejects.toThrow(
        'ACCESS_KEY_SECRET must be at least 32 characters',
      );
    },
  );
});
