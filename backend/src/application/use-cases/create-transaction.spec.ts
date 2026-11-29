import { errAsync, okAsync } from 'neverthrow';
import {
  FakeCustomers,
  FakeDeliveries,
  FakeGateway,
  FakeProducts,
  FakeTransactions,
  World,
} from '../../../test/fakes/in-memory';
import { DomainError } from '../../domain/errors';
import { CreateTransaction } from './create-transaction';
import {
  MAX_QUANTITY,
  validateCreateTransaction,
  type CreateTransactionCommand,
} from './create-transaction.command';

const PRODUCT = '11111111-1111-4111-8111-111111111111';
const KEY = '22222222-2222-4222-8222-222222222222';
const FEES = { baseFeeInPesos: 3_000, deliveryFeeInPesos: 8_000 };

const command = (
  over: Partial<CreateTransactionCommand> = {},
): CreateTransactionCommand => ({
  idempotencyKey: KEY,
  productId: PRODUCT,
  quantity: 2,
  cardToken: 'tok_test_abc',
  acceptanceToken: 'acc_token',
  personalDataAuthToken: 'pda_token',
  customer: {
    email: 'Ana@Mail.co',
    fullName: 'Ana Perez',
    phone: '3001234567',
  },
  delivery: {
    address: 'Calle 1 # 2-3',
    city: 'Bogota',
    region: 'DC',
    postalCode: '110111',
  },
  ...over,
});

const setup = () => {
  const world = new World();
  world.products.set(PRODUCT, {
    id: PRODUCT,
    name: 'Keyboard',
    description: 'd',
    priceInPesos: 100_000,
    stock: 5,
    imageUrl: 'u',
  });
  const transactions = new FakeTransactions(world);
  const gateway = new FakeGateway();
  const useCase = new CreateTransaction(
    new FakeProducts(world),
    new FakeCustomers(world),
    new FakeDeliveries(world),
    transactions,
    gateway,
    FEES,
  );
  return {
    world,
    transactions,
    gateway,
    useCase,
    stock: () => world.products.get(PRODUCT)!.stock,
  };
};

describe('CreateTransaction railway', () => {
  it('happy path: reserves stock, creates PENDING, calls the gateway and stores its id', async () => {
    const { useCase, gateway, stock, world } = setup();
    const tx = (await useCase.execute(command()))._unsafeUnwrap();
    expect(tx).toMatchObject({
      status: 'PENDING',
      gatewayTransactionId: 'gw-1',
      reference: KEY,
      subtotalInPesos: 200_000,
      totalInPesos: 211_000, // + base fee 3.000 + delivery fee 8.000
    });
    expect(stock()).toBe(3);
    expect(gateway.calls).toEqual(['create']);
    expect([...world.customers.values()][0].email).toBe('ana@mail.co');
  });

  it('an immediate APPROVED is stored as PENDING: only the sync approves', async () => {
    const { useCase, gateway } = setup();
    gateway.create = (i) =>
      okAsync({
        gatewayTransactionId: 'gw-9',
        reference: i.reference,
        status: 'APPROVED',
        amountInPesos: i.amountInPesos,
        currency: 'COP',
      });
    expect((await useCase.execute(command()))._unsafeUnwrap()).toMatchObject({
      status: 'PENDING',
      gatewayTransactionId: 'gw-9',
    });
  });

  it('a DECLINED answer is a normal result (not an error) and releases the stock', async () => {
    const { useCase, gateway, stock } = setup();
    gateway.create = (i) =>
      okAsync({
        gatewayTransactionId: 'gw-2',
        reference: i.reference,
        status: 'DECLINED',
        amountInPesos: i.amountInPesos,
        currency: 'COP',
      });
    expect((await useCase.execute(command()))._unsafeUnwrap()).toMatchObject({
      status: 'DECLINED',
    });
    expect(stock()).toBe(5);
  });

  it.each([
    ['another amount', { amountInPesos: 1 }],
    ['another currency', { currency: 'USD' }],
    ['another reference', { reference: 'someone-else' }],
  ])(
    'an inconsistent gateway answer (%s) closes nothing: stays PENDING with the stock reserved',
    async (_name, over) => {
      const { useCase, gateway, world, stock } = setup();
      gateway.create = (i) =>
        okAsync({
          gatewayTransactionId: 'gw-x',
          reference: i.reference,
          status: 'DECLINED', // would release the stock if it were trusted
          amountInPesos: i.amountInPesos,
          currency: 'COP',
          ...over,
        });
      const tx = (await useCase.execute(command()))._unsafeUnwrap();
      expect(tx).toMatchObject({
        status: 'PENDING',
        gatewayTransactionId: null,
      });
      expect([...world.transactions.values()][0].status).toBe('PENDING');
      expect(stock()).toBe(3);
    },
  );

  it('a retry with the same idempotency key returns the same transaction without charging again', async () => {
    const { useCase, gateway, stock } = setup();
    const first = (await useCase.execute(command()))._unsafeUnwrap();
    const again = (await useCase.execute(command()))._unsafeUnwrap();
    expect(again.id).toBe(first.id);
    expect(gateway.calls).toEqual(['create']);
    expect(stock()).toBe(3);
  });

  it('replays an in-flight retry even when the first request reserved the last units', async () => {
    const { useCase, gateway, world, stock } = setup();
    world.products.get(PRODUCT)!.stock = 2;
    const results = await Promise.all([
      useCase.execute(command()),
      useCase.execute(command()),
    ]);
    const [first, second] = results.map((result) => result._unsafeUnwrap());
    expect(first.id).toBe(second.id);
    expect([first.replayed, second.replayed]).toContain(true);
    expect(gateway.calls).toEqual(['create']);
    expect(stock()).toBe(0);
  });

  it.each([
    ['another quantity', { quantity: 3 }],
    [
      'another delivery address',
      {
        delivery: {
          address: 'Calle 99 # 9-9',
          city: 'Bogota',
          region: 'Cundinamarca',
          postalCode: '110111',
        },
      },
    ],
    [
      'another phone',
      {
        customer: {
          email: 'ana@mail.co',
          fullName: 'Ana',
          phone: '3001112233',
        },
      },
    ],
    ['another product', { productId: '33333333-3333-4333-8333-333333333333' }],
    [
      'another customer',
      {
        customer: {
          email: 'other@mail.co',
          fullName: 'Otro',
          phone: '3009998888',
        },
      },
    ],
  ])(
    'reusing an idempotency key with %s is a conflict, never the old purchase',
    async (_name, over) => {
      const { useCase, gateway, world, stock } = setup();
      await useCase.execute(command());
      const second = (
        await useCase.execute(
          command(over as Partial<CreateTransactionCommand>),
        )
      )._unsafeUnwrapErr();
      expect(second).toEqual({
        type: 'CONFLICT',
        message: 'idempotencyKey was already used for a different purchase',
      });
      expect(world.transactions.size).toBe(1);
      expect(gateway.calls.filter((c) => c === 'create')).toHaveLength(1);
      expect(stock()).toBe(3);
    },
  );

  it('a concurrent request with the same key but different data is also a conflict', async () => {
    const { useCase } = setup();
    const [a, b] = await Promise.all([
      useCase.execute(command()),
      useCase.execute(command({ quantity: 3 })),
    ]);
    expect([a.isOk(), b.isOk()].filter(Boolean)).toHaveLength(1);
    expect([a, b].find((r) => r.isErr())?._unsafeUnwrapErr().type).toBe(
      'CONFLICT',
    );
  });

  it('tells a new purchase from an idempotent retry', async () => {
    const { useCase } = setup();
    expect((await useCase.execute(command()))._unsafeUnwrap().replayed).toBe(
      false,
    );
    expect((await useCase.execute(command()))._unsafeUnwrap().replayed).toBe(
      true,
    );
  });

  it('two simultaneous requests with the same key: one purchase, both get it, no error', async () => {
    const { useCase, gateway, world, stock } = setup();
    const [a, b] = await Promise.all([
      useCase.execute(command()),
      useCase.execute(command()),
    ]);
    expect(a._unsafeUnwrap().id).toBe(b._unsafeUnwrap().id);
    expect(world.transactions.size).toBe(1);
    expect(gateway.calls.filter((c) => c === 'create')).toHaveLength(1);
    expect(stock()).toBe(3);
  });

  it('a persistence failure that is not a duplicate key still surfaces', async () => {
    const { useCase, transactions, world } = setup();
    transactions.create = (() =>
      errAsync(
        DomainError.persistence(),
      )) as unknown as typeof transactions.create;
    expect((await useCase.execute(command()))._unsafeUnwrapErr()).toEqual({
      type: 'PERSISTENCE_ERROR',
    });
    expect(world.transactions.size).toBe(0);
  });

  it('invalid command: fails before touching anything', async () => {
    const { useCase, gateway, world } = setup();
    expect(
      (await useCase.execute(command({ quantity: 0 })))._unsafeUnwrapErr().type,
    ).toBe('VALIDATION');
    expect(gateway.calls).toEqual([]);
    expect(world.transactions.size).toBe(0);
  });

  it('unknown product: NOT_FOUND, no transaction, no gateway call', async () => {
    const { useCase, gateway, world } = setup();
    const err = (
      await useCase.execute(
        command({ productId: '33333333-3333-4333-8333-333333333333' }),
      )
    )._unsafeUnwrapErr();
    expect(err.type).toBe('NOT_FOUND');
    expect(gateway.calls).toEqual([]);
    expect(world.transactions.size).toBe(0);
  });

  it('not enough stock: OUT_OF_STOCK, no transaction, no gateway call', async () => {
    const { useCase, gateway, world, stock } = setup();
    expect(
      (await useCase.execute(command({ quantity: 6 })))._unsafeUnwrapErr(),
    ).toEqual({ type: 'OUT_OF_STOCK', productId: PRODUCT });
    expect(gateway.calls).toEqual([]);
    expect(world.transactions.size).toBe(0);
    expect(world.customers.size).toBe(0); // no personal data stored for a purchase that never happened
    expect(stock()).toBe(5);
  });

  it('forwards both accepted tokens to the gateway', async () => {
    const { useCase, gateway } = setup();
    let sent: Record<string, unknown> = {};
    gateway.create = (i) => {
      sent = i as unknown as Record<string, unknown>;
      return okAsync({
        gatewayTransactionId: 'gw-1',
        reference: i.reference,
        status: 'PENDING',
        amountInPesos: i.amountInPesos,
        currency: 'COP',
      });
    };
    await useCase.execute(command());
    expect(sent).toMatchObject({
      acceptanceToken: 'acc_token',
      personalDataAuthToken: 'pda_token',
      cardToken: 'tok_test_abc',
    });
  });

  it('an expired acceptance token (gateway 4xx): ERROR, stock released, the client must start a new attempt', async () => {
    const { useCase, gateway, world, stock } = setup();
    gateway.create = () => errAsync(DomainError.gateway('rejected (422)'));
    expect((await useCase.execute(command()))._unsafeUnwrapErr()).toMatchObject(
      { type: 'GATEWAY_ERROR', ambiguous: false },
    );
    expect([...world.transactions.values()][0].status).toBe('ERROR');
    expect(stock()).toBe(5);
  });

  it('definitive gateway rejection: ERROR, stock released, error propagates', async () => {
    const { useCase, gateway, world, stock } = setup();
    gateway.create = () => errAsync(DomainError.gateway('rejected (422)'));
    expect((await useCase.execute(command()))._unsafeUnwrapErr().type).toBe(
      'GATEWAY_ERROR',
    );
    expect([...world.transactions.values()][0].status).toBe('ERROR');
    expect(stock()).toBe(5);
  });

  it('ambiguous gateway outcome (timeout): stays PENDING with the stock reserved, for the sync to resolve', async () => {
    const { useCase, gateway, stock } = setup();
    gateway.create = () =>
      errAsync(DomainError.gateway('payment gateway unreachable', true));
    expect((await useCase.execute(command()))._unsafeUnwrap()).toMatchObject({
      status: 'PENDING',
      gatewayTransactionId: null,
    });
    expect(stock()).toBe(3);
  });

  it('persistence failing after the gateway answered: the purchase exists, so it is returned as PENDING for the sync to resolve', async () => {
    const { useCase, transactions, world, stock } = setup();
    transactions.failUpdateStatus = true;
    expect((await useCase.execute(command()))._unsafeUnwrap()).toMatchObject({
      status: 'PENDING',
      gatewayTransactionId: null,
    });
    expect([...world.transactions.values()][0].status).toBe('PENDING');
    expect(stock()).toBe(3);
  });

  it('database fully down after the charge: the error surfaces', async () => {
    const { useCase, transactions } = setup();
    transactions.failUpdateStatus = true;
    transactions.findByReference = ((_ref: string) => {
      // first lookup (idempotency) works; the one after the failure does not
      transactions.findByReference = (() =>
        errAsync(
          DomainError.persistence(),
        )) as unknown as typeof transactions.findByReference;
      return okAsync(null);
    }) as unknown as typeof transactions.findByReference;
    expect((await useCase.execute(command()))._unsafeUnwrapErr()).toEqual({
      type: 'PERSISTENCE_ERROR',
    });
  });
});

describe('validateCreateTransaction', () => {
  it('normalizes: trims strings and lower-cases the email', () => {
    const v = validateCreateTransaction(
      command({
        cardToken: '  tok_x  ',
        customer: {
          email: ' A@B.co ',
          fullName: ' Ana ',
          phone: '+573001234567',
        },
      }),
    )._unsafeUnwrap();
    expect(v.cardToken).toBe('tok_x');
    expect(v.customer).toEqual({
      email: 'a@b.co',
      fullName: 'Ana',
      phone: '+573001234567',
    });
  });

  it.each([
    ['bad idempotency key', { idempotencyKey: 'abc' }],
    ['empty idempotency key', { idempotencyKey: '' }],
    ['bad product id', { productId: 'not-a-uuid' }],
    ['zero quantity', { quantity: 0 }],
    ['fractional quantity', { quantity: 1.5 }],
    ['quantity above the limit', { quantity: MAX_QUANTITY + 1 }],
    ['missing card token', { cardToken: '' }],
    ['missing acceptance token', { acceptanceToken: '' }],
    ['missing personal data token', { personalDataAuthToken: ' ' }],
    ['oversized acceptance token', { acceptanceToken: 'x'.repeat(2001) }],
    ['a card number instead of a token', { cardToken: '4242 4242 4242 4242' }],
    ['a bare card number', { cardToken: '4242424242424242' }],
    [
      'bad email',
      { customer: { email: 'nope', fullName: 'Ana', phone: '3001234567' } },
    ],
    [
      'missing name',
      { customer: { email: 'a@b.co', fullName: '  ', phone: '3001234567' } },
    ],
    [
      'bad phone',
      { customer: { email: 'a@b.co', fullName: 'Ana', phone: 'abc' } },
    ],
    ['missing customer', { customer: undefined }],
    [
      'missing address',
      { delivery: { address: '', city: 'c', region: 'r', postalCode: '1' } },
    ],
    [
      'missing city',
      { delivery: { address: 'a', city: '', region: 'r', postalCode: '1' } },
    ],
    [
      'missing region',
      { delivery: { address: 'a', city: 'c', region: '', postalCode: '1' } },
    ],
    [
      'missing postal code',
      { delivery: { address: 'a', city: 'c', region: 'r', postalCode: '' } },
    ],
    ['missing delivery', { delivery: undefined }],
    ['non-string fields', { cardToken: 123 as unknown as string }],
  ])('rejects %s', (_name, over) => {
    expect(
      validateCreateTransaction(
        command(over as Partial<CreateTransactionCommand>),
      )._unsafeUnwrapErr().type,
    ).toBe('VALIDATION');
  });
});
