import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { createDb, type Db } from '../src/infrastructure/persistence/database';

const withDatabase = (url: string, name: string) => {
  const u = new URL(url);
  u.pathname = `/${name}`;
  return u.toString();
};

/** Separate `<db>_test` database on the same server, created and migrated on demand. */
export async function openTestDb(): Promise<{
  db: Db;
  url: string;
  close: () => Promise<void>;
}> {
  const url = process.env.DATABASE_URL;
  if (!url)
    throw new Error('DATABASE_URL is required to run persistence tests');
  const testName = `${new URL(url).pathname.slice(1)}_test`;

  const admin = new Pool({ connectionString: withDatabase(url, 'postgres') });
  const exists = await admin.query(
    'SELECT 1 FROM pg_database WHERE datname = $1',
    [testName],
  );
  if (exists.rowCount === 0) await admin.query(`CREATE DATABASE "${testName}"`);
  await admin.end();

  const testUrl = withDatabase(url, testName);
  const { db, pool } = createDb(testUrl);
  await migrate(db, { migrationsFolder: './drizzle' });
  await db.execute(
    sql.raw('TRUNCATE deliveries, transactions, customers, products CASCADE'),
  );
  return { db, url: testUrl, close: () => pool.end() };
}
