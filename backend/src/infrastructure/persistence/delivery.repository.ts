import { eq } from 'drizzle-orm';
import type { DeliveryRepository } from '../../application/ports';
import type { Db } from './database';
import { one, run } from './db-result';
import { deliveries } from './schema';

export class DrizzleDeliveryRepository implements DeliveryRepository {
  constructor(private readonly db: Db) {}

  findById(id: string) {
    return run(async () =>
      one(
        'Delivery',
        id,
        await this.db.select().from(deliveries).where(eq(deliveries.id, id)),
      ),
    );
  }
}
