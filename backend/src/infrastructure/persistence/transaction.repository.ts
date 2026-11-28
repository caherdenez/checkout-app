import { and, eq, gte, sql } from 'drizzle-orm';
import type { TransactionRepository } from '../../application/ports';
import { DomainError } from '../../domain/errors';
import type {
  DeliveryData,
  NewTransaction,
  TransactionStatus,
} from '../../domain/entities';
import type { Db } from './database';
import { Rollback, one, run } from './db-result';
import { deliveries, products, transactions } from './schema';

export class DrizzleTransactionRepository implements TransactionRepository {
  constructor(private readonly db: Db) {}

  create(data: NewTransaction, delivery: DeliveryData) {
    return run(() =>
      this.db.transaction(async (tx) => {
        const [created] = await tx
          .insert(transactions)
          .values(data)
          .returning();
        await tx
          .insert(deliveries)
          .values({ ...delivery, transactionId: created.id });
        return created;
      }),
    );
  }

  findById(id: string) {
    return run(async () =>
      one(
        'Transaction',
        id,
        await this.db
          .select()
          .from(transactions)
          .where(eq(transactions.id, id)),
      ),
    );
  }

  updateStatus(
    id: string,
    status: TransactionStatus,
    gatewayTransactionId?: string,
  ) {
    return run(async () => {
      const updated = await this.db
        .update(transactions)
        .set({
          status,
          updatedAt: new Date(),
          ...(gatewayTransactionId ? { gatewayTransactionId } : {}),
        })
        .where(and(eq(transactions.id, id), eq(transactions.status, 'PENDING')))
        .returning();
      // Already final (or missing): return the stored row untouched, so repeated syncs are no-ops.
      return (
        updated[0] ??
        one(
          'Transaction',
          id,
          await this.db
            .select()
            .from(transactions)
            .where(eq(transactions.id, id)),
        )
      );
    });
  }

  approve(id: string) {
    return run(() =>
      this.db.transaction(async (tx) => {
        const current = one(
          'Transaction',
          id,
          await tx
            .select()
            .from(transactions)
            .where(eq(transactions.id, id))
            .for('update'),
        );
        // Only PENDING can be approved; any final status (APPROVED, DECLINED...) is returned untouched.
        if (current.status !== 'PENDING') return current;

        const stock = await tx
          .update(products)
          .set({ stock: sql`${products.stock} - ${current.quantity}` })
          .where(
            and(
              eq(products.id, current.productId),
              gte(products.stock, current.quantity),
            ),
          )
          .returning({ id: products.id });
        if (stock.length === 0)
          throw new Rollback(DomainError.outOfStock(current.productId));

        await tx
          .update(deliveries)
          .set({ status: 'CONFIRMED' })
          .where(eq(deliveries.transactionId, id));
        const [approved] = await tx
          .update(transactions)
          .set({ status: 'APPROVED', updatedAt: new Date() })
          .where(eq(transactions.id, id))
          .returning();
        return approved;
      }),
    );
  }
}
