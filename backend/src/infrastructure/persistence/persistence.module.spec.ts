import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { openTestDb } from '../../../test/test-db';
import {
  PRODUCT_REPOSITORY,
  type ProductRepository,
} from '../../application/ports';
import { createDb } from './database';
import { PersistenceModule } from './persistence.module';

const originalUrl = process.env.DATABASE_URL;
// openTestDb derives `<db>_test` from DATABASE_URL, so never leave it pointing at the test DB.
afterEach(() => {
  process.env.DATABASE_URL = originalUrl;
});

it('wires repositories from DATABASE_URL and closes the pool on shutdown', async () => {
  const { url, close } = await openTestDb();
  process.env.DATABASE_URL = url;
  const moduleRef = await Test.createTestingModule({
    imports: [ConfigModule.forRoot({ isGlobal: true }), PersistenceModule],
  }).compile();
  const products = moduleRef.get<ProductRepository>(PRODUCT_REPOSITORY);
  expect((await products.findAll()).isOk()).toBe(true);
  await moduleRef.close();
  await close();
});

it('logs idle pool errors instead of crashing', async () => {
  const { url, close } = await openTestDb();
  const { pool } = createDb(url);
  expect(() => (pool as Pool).emit('error', new Error('boom'))).not.toThrow();
  await pool.end();
  await close();
});
