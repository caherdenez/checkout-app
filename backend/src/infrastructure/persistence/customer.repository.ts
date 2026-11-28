import { eq } from 'drizzle-orm';
import type { CustomerRepository } from '../../application/ports';
import type { CustomerData } from '../../domain/entities';
import type { Db } from './database';
import { one, run } from './db-result';
import { customers } from './schema';

export class DrizzleCustomerRepository implements CustomerRepository {
  constructor(private readonly db: Db) {}

  findById(id: string) {
    return run(async () =>
      one(
        'Customer',
        id,
        await this.db.select().from(customers).where(eq(customers.id, id)),
      ),
    );
  }

  upsertByEmail(data: CustomerData) {
    return run(async () =>
      one(
        'Customer',
        data.email,
        await this.db
          .insert(customers)
          .values(data)
          .onConflictDoUpdate({
            target: customers.email,
            set: { fullName: data.fullName, phone: data.phone },
          })
          .returning(),
      ),
    );
  }
}
