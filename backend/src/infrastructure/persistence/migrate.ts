import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDb } from './database';

/**
 * Applies the pending migrations and exits. Used as a release step (or by the container entrypoint)
 * so the schema is ready before the app takes traffic. It runs from the backend root, where the
 * `drizzle/` folder lives.
 */
async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required');
  const { db, pool } = createDb(url);
  try {
    await migrate(db, { migrationsFolder: './drizzle' });
    console.log('Migrations applied');
  } finally {
    await pool.end();
  }
}

main().catch((error: Error) => {
  console.error(`Migration failed: ${error.message}`);
  process.exit(1);
});
