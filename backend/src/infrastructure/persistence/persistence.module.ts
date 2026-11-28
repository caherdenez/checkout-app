import {
  Global,
  Module,
  type OnApplicationShutdown,
  Inject,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Pool } from 'pg';
import {
  CUSTOMER_REPOSITORY,
  DELIVERY_REPOSITORY,
  PRODUCT_REPOSITORY,
  TRANSACTION_REPOSITORY,
} from '../../application/ports';
import { DrizzleCustomerRepository } from './customer.repository';
import { READINESS } from '../readiness';
import { createDb, DB, type Db } from './database';
import { DbReadiness } from './db-readiness';
import { DrizzleDeliveryRepository } from './delivery.repository';
import { DrizzleProductRepository } from './product.repository';
import { DrizzleTransactionRepository } from './transaction.repository';

const POOL = Symbol('POOL');

@Global()
@Module({
  providers: [
    {
      provide: POOL,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        createDb(config.getOrThrow<string>('DATABASE_URL')),
    },
    { provide: DB, inject: [POOL], useFactory: (p: { db: Db }) => p.db },
    {
      provide: READINESS,
      inject: [DB],
      useFactory: (db: Db) => new DbReadiness(db),
    },
    {
      provide: PRODUCT_REPOSITORY,
      inject: [DB],
      useFactory: (db: Db) => new DrizzleProductRepository(db),
    },
    {
      provide: CUSTOMER_REPOSITORY,
      inject: [DB],
      useFactory: (db: Db) => new DrizzleCustomerRepository(db),
    },
    {
      provide: DELIVERY_REPOSITORY,
      inject: [DB],
      useFactory: (db: Db) => new DrizzleDeliveryRepository(db),
    },
    {
      provide: TRANSACTION_REPOSITORY,
      inject: [DB],
      useFactory: (db: Db) => new DrizzleTransactionRepository(db),
    },
  ],
  exports: [
    READINESS,
    PRODUCT_REPOSITORY,
    CUSTOMER_REPOSITORY,
    DELIVERY_REPOSITORY,
    TRANSACTION_REPOSITORY,
  ],
})
export class PersistenceModule implements OnApplicationShutdown {
  constructor(@Inject(POOL) private readonly handle: { pool: Pool }) {}

  async onApplicationShutdown() {
    await this.handle.pool.end();
  }
}
