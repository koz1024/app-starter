import { mysqlTable, int, varchar, timestamp } from 'drizzle-orm/mysql-core';

export const payment_customers = mysqlTable('payment_customers', {
  id:                     int('id').autoincrement().primaryKey(),
  payerId:          int('payer_id').notNull(),
  providerId:             int('provider_id').notNull(),
  customerKey:            varchar('customer_key', { length: 32 }).notNull().unique(),
  customerReference:      varchar('customer_reference', { length: 255 }).notNull(),
  paymentMethodReference: varchar('payment_method_reference', { length: 255 }),
  cardBrand:              varchar('card_brand', { length: 32 }),
  cardLast4:              varchar('card_last4', { length: 4 }),
  ownerId:                int('owner_id').notNull(),
  createdAt:              timestamp('created_at').notNull().defaultNow(),
  updatedAt:              timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  deletedAt:              timestamp('deleted_at'),
});

export type PaymentCustomerRow = typeof payment_customers.$inferSelect;
export type NewPaymentCustomerRow = typeof payment_customers.$inferInsert;
