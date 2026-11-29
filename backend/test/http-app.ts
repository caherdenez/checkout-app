import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { CreateTransaction } from '../src/application/use-cases/create-transaction';
import {
  GetCustomer,
  GetDelivery,
  GetPaymentTerms,
  GetProduct,
  GetProducts,
  GetTransaction,
  RecoverTransaction,
} from '../src/application/use-cases/queries';
import { QuoteTransaction } from '../src/application/use-cases/quote-transaction';
import { ResolveStalePending } from '../src/application/use-cases/resolve-stale-pending';
import { SyncTransactionStatus } from '../src/application/use-cases/sync-transaction-status';
import { AccessKeyGuard } from '../src/infrastructure/http/access-key.guard';
import { AccessKeys } from '../src/infrastructure/http/access-keys';
import { READINESS, type Readiness } from '../src/infrastructure/readiness';
import { configureApp } from '../src/infrastructure/http/configure-app';
import { HTTP_CONTROLLERS } from '../src/infrastructure/http/http.module';
import { setupSwagger } from '../src/infrastructure/http/setup-swagger';
import {
  FakeCustomers,
  FakeDeliveries,
  FakeGateway,
  FakeProducts,
  FakeTransactions,
  World,
} from './fakes/in-memory';

export const ACCESS_SECRET = 'test-access-key-secret-0123456789abcdef';
export const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';

/**
 * The real controllers and use cases mounted over in-memory adapters: the same HTTP app, without a
 * database or a network. This is what the hexagonal split buys.
 */
export async function createHttpApp(): Promise<{
  app: INestApplication;
  world: World;
  gateway: FakeGateway;
  readiness: { ready: boolean };
}> {
  const world = new World();
  world.products.set(PRODUCT_ID, {
    id: PRODUCT_ID,
    name: 'Keyboard',
    description: 'Compact keyboard',
    priceInPesos: 100_000,
    stock: 5,
    imageUrl: 'https://img.test/k.png',
  });
  const products = new FakeProducts(world);
  const transactions = new FakeTransactions(world);
  const gateway = new FakeGateway();
  const sync = new SyncTransactionStatus(transactions, gateway);
  const stale = new ResolveStalePending(transactions, sync);
  const readiness = { ready: true };
  const readinessProbe: Readiness = { isReady: async () => readiness.ready };
  const fees = { baseFeeInPesos: 3_000, deliveryFeeInPesos: 8_000 };

  const moduleRef = await Test.createTestingModule({
    controllers: HTTP_CONTROLLERS,
    providers: [
      { provide: AccessKeys, useValue: new AccessKeys(ACCESS_SECRET) },
      AccessKeyGuard,
      { provide: READINESS, useValue: readinessProbe },
      { provide: GetProducts, useValue: new GetProducts(products, stale) },
      { provide: GetProduct, useValue: new GetProduct(products, stale) },
      {
        provide: GetCustomer,
        useValue: new GetCustomer(new FakeCustomers(world), transactions),
      },
      {
        provide: GetDelivery,
        useValue: new GetDelivery(new FakeDeliveries(world)),
      },
      { provide: GetPaymentTerms, useValue: new GetPaymentTerms(gateway) },
      { provide: SyncTransactionStatus, useValue: sync },
      { provide: GetTransaction, useValue: new GetTransaction(transactions) },
      {
        provide: RecoverTransaction,
        useValue: new RecoverTransaction(transactions),
      },
      {
        provide: QuoteTransaction,
        useValue: new QuoteTransaction(products, fees),
      },
      {
        provide: CreateTransaction,
        useValue: new CreateTransaction(
          products,
          new FakeCustomers(world),
          new FakeDeliveries(world),
          transactions,
          gateway,
          fees,
        ),
      },
    ],
  }).compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  setupSwagger(app);
  await app.init();
  return { app, world, gateway, readiness };
}
