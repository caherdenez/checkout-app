import { and, eq, gte, lt, or, isNull, lte, sql } from 'drizzle-orm';
import type { TransactionRepository } from '../../application/ports';
import { DomainError } from '../../domain/errors';
import type {
  CustomerData,
  DeliveryData,
  NewTransaction,
  TransactionStatus,
} from '../../domain/entities';
import type { Db } from './database';
import { Rollback, one, run } from './db-result';
import { customers, deliveries, products, transactions } from './schema';

const RELEASING: TransactionStatus[] = ['DECLINED', 'VOIDED', 'ERROR'];

export class DrizzleTransactionRepository implements TransactionRepository {
  constructor(private readonly db: Db) {}

  /** Reserves stock and creates the PENDING transaction + delivery in one DB transaction. */
  create(data: NewTransaction, customer: CustomerData, delivery: DeliveryData) {
    return run(() =>
      this.db.transaction(async (tx) => {
        const reserved = await tx
          .update(products)
          .set({ stock: sql`${products.stock} - ${data.quantity}` })
          .where(
            and(
              eq(products.id, data.productId),
              gte(products.stock, data.quantity),
            ),
          )
          .returning({ id: products.id });
        if (reserved.length === 0) {
          const exists = await tx
            .select({ id: products.id })
            .from(products)
            .where(eq(products.id, data.productId));
          throw new Rollback(
            exists.length === 0
              ? DomainError.notFound('Product', data.productId)
              : DomainError.outOfStock(data.productId),
          );
        }
        // Same DB transaction as the reservation: a purchase that fails leaves the customer untouched.
        const [stored] = await tx
          .insert(customers)
          .values(customer)
          .onConflictDoUpdate({
            target: customers.email,
            set: { fullName: customer.fullName, phone: customer.phone },
          })
          .returning();
        const [created] = await tx
          .insert(transactions)
          .values({ ...data, customerId: stored.id })
          .returning();
        await tx
          .insert(deliveries)
          // Same id as its transaction: one delivery per purchase, addressable without a lookup.
          .values({ ...delivery, id: created.id, transactionId: created.id });
        return created;
      }),
    );
  }

  findById(id: string) {
    return run(async () =>
      one('Transaction', id, await this.select(this.db, id)),
    );
  }

  findByReference(reference: string) {
    return run(
      async () =>
        (
          await this.db
            .select()
            .from(transactions)
            .where(eq(transactions.reference, reference))
        )[0] ?? null,
    );
  }

  /**
   * Moves a PENDING transaction to `status`. DECLINED/VOIDED/ERROR give the reserved stock back,
   * once: the update only matches PENDING rows. Final or missing rows are returned untouched.
   */
  updateStatus(
    id: string,
    status: Exclude<TransactionStatus, 'APPROVED'>,
    gatewayTransactionId?: string,
  ) {
    return run(() =>
      this.db.transaction(async (tx) => {
        const [updated] = await tx
          .update(transactions)
          .set({
            status,
            updatedAt: new Date(),
            ...(gatewayTransactionId ? { gatewayTransactionId } : {}),
          })
          .where(
            and(eq(transactions.id, id), eq(transactions.status, 'PENDING')),
          )
          .returning();
        if (!updated) return one('Transaction', id, await this.select(tx, id));
        if (RELEASING.includes(status)) {
          await tx
            .update(products)
            .set({ stock: sql`${products.stock} + ${updated.quantity}` })
            .where(eq(products.id, updated.productId));
        }
        return updated;
      }),
    );
  }

  registerSyncAttempt(id: string, now: Date, minIntervalMs: number) {
    return run(async () => {
      const [counted] = await this.db
        .update(transactions)
        .set({
          syncAttempts: sql`${transactions.syncAttempts} + 1`,
          lastSyncAt: now,
        })
        .where(
          and(
            eq(transactions.id, id),
            eq(transactions.status, 'PENDING'),
            or(
              isNull(transactions.lastSyncAt),
              lte(
                transactions.lastSyncAt,
                new Date(now.getTime() - minIntervalMs),
              ),
            ),
          ),
        )
        .returning();
      return counted ?? one('Transaction', id, await this.select(this.db, id));
    });
  }

  findStalePending(olderThan: Date, limit: number) {
    return run(() =>
      this.db
        .select()
        .from(transactions)
        .where(
          and(
            eq(transactions.status, 'PENDING'),
            lt(transactions.createdAt, olderThan),
          ),
        )
        // Random on purpose: payments that stay PENDING at the gateway must not starve the others.
        .orderBy(sql`random()`)
        .limit(limit),
    );
  }

  /** PENDING -> APPROVED and delivery CONFIRMED; stock was already reserved by create(). */
  approve(id: string, gatewayTransactionId?: string) {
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
        // Only PENDING can be approved; any final status is returned untouched.
        if (current.status !== 'PENDING') return current;

        await tx
          .update(deliveries)
          .set({ status: 'CONFIRMED' })
          .where(eq(deliveries.transactionId, id));
        const [approved] = await tx
          .update(transactions)
          .set({
            status: 'APPROVED',
            updatedAt: new Date(),
            ...(gatewayTransactionId ? { gatewayTransactionId } : {}),
          })
          .where(eq(transactions.id, id))
          .returning();
        return approved;
      }),
    );
  }

  private select(db: Pick<Db, 'select'>, id: string) {
    return db.select().from(transactions).where(eq(transactions.id, id));
  }
}
