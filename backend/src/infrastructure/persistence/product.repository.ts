import { eq } from 'drizzle-orm';
import type { ProductRepository } from '../../application/ports';
import type { Db } from './database';
import { one, run } from './db-result';
import { products } from './schema';

export class DrizzleProductRepository implements ProductRepository {
  constructor(private readonly db: Db) {}

  findAll() {
    return run(() => this.db.select().from(products).orderBy(products.name));
  }

  findById(id: string) {
    return run(async () =>
      one(
        'Product',
        id,
        await this.db.select().from(products).where(eq(products.id, id)),
      ),
    );
  }
}
