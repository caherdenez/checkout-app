import {
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import type { TransactionStatus } from '../../domain/entities';

export const products = pgTable('products', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  priceInCents: integer('price_in_cents').notNull(),
  stock: integer('stock').notNull(),
  imageUrl: text('image_url').notNull(),
});

export const customers = pgTable('customers', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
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
    subtotalInCents: integer('subtotal_in_cents').notNull(),
    baseFeeInCents: integer('base_fee_in_cents').notNull(),
    deliveryFeeInCents: integer('delivery_fee_in_cents').notNull(),
    totalInCents: integer('total_in_cents').notNull(),
    status: text('status')
      .$type<TransactionStatus>()
      .notNull()
      .default('PENDING'),
    gatewayTransactionId: text('gateway_transaction_id'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [index('transactions_status_idx').on(t.status)],
);

export const deliveries = pgTable('deliveries', {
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
});
