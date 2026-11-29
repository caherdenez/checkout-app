import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { TransactionStatus } from '../../domain/entities';

export const products = pgTable(
  'products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    priceInPesos: integer('price_in_pesos').notNull(),
    stock: integer('stock').notNull(),
    imageUrl: text('image_url').notNull(),
  },
  (t) => [check('products_stock_non_negative', sql`${t.stock} >= 0`)],
);

// One row per purchase (a snapshot): a later purchase must never rewrite an earlier one's contact data.
export const customers = pgTable('customers', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull(),
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull(),
});

export const transactions = pgTable(
  'transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reference: text('reference').notNull().unique(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    quantity: integer('quantity').notNull(),
    subtotalInPesos: integer('subtotal_in_pesos').notNull(),
    baseFeeInPesos: integer('base_fee_in_pesos').notNull(),
    deliveryFeeInPesos: integer('delivery_fee_in_pesos').notNull(),
    totalInPesos: integer('total_in_pesos').notNull(),
    status: text('status')
      .$type<TransactionStatus>()
      .notNull()
      .default('PENDING'),
    gatewayTransactionId: text('gateway_transaction_id'),
    syncAttempts: integer('sync_attempts').notNull().default(0),
    lastSyncAt: timestamp('last_sync_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index('transactions_status_idx').on(t.status),
    check('transactions_quantity_positive', sql`${t.quantity} > 0`),
    check(
      'transactions_status_valid',
      sql`${t.status} IN ('PENDING', 'APPROVED', 'DECLINED', 'VOIDED', 'ERROR')`,
    ),
  ],
);

export const deliveries = pgTable(
  'deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    transactionId: uuid('transaction_id')
      .notNull()
      .unique()
      .references(() => transactions.id),
    address: text('address').notNull(),
    city: text('city').notNull(),
    region: text('region').notNull(),
    postalCode: text('postal_code').notNull(),
    status: text('status').notNull().default('PENDING'),
  },
  (t) => [
    check(
      'deliveries_status_valid',
      sql`${t.status} IN ('PENDING', 'CONFIRMED')`,
    ),
  ],
);
