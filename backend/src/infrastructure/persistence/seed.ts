import 'dotenv/config';
import { createDb } from './database';
import { products } from './schema';
import { seedProducts } from './seed-data';

async function main() {
  const { db, pool } = createDb(process.env.DATABASE_URL!);
  await db.insert(products).values(seedProducts).onConflictDoNothing();
  await pool.end();
  console.log(`Seeded ${seedProducts.length} products`);
}
void main();
