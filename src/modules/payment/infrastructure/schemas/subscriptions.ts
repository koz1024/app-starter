import { mysqlTable, int, varchar, boolean, timestamp } from 'drizzle-orm/mysql-core';

export const subscriptions = mysqlTable('subscriptions', {
  id:                    int('id').autoincrement().primaryKey(),
  payerId:         int('payer_id').notNull(),
  productId:             int('product_id').notNull(),
  priceId:               int('price_id').notNull(),
  providerId:            int('provider_id').notNull(),
  firstChargeId:         int('first_charge_id').notNull(),
  firstPaidChargeId:     int('first_paid_charge_id'),
  subscriptionReference: varchar('subscription_reference', { length: 255 }).notNull().unique(),
  status:                varchar('status', { length: 24 }).notNull().default('incomplete'),
  currentPeriodEnd:      timestamp('current_period_end'),
  cancelAtPeriodEnd:     boolean('cancel_at_period_end').notNull().default(false),
  canceledAt:            timestamp('canceled_at'),
  endedAt:               timestamp('ended_at'),
  lastPaymentFailureKey: varchar('last_payment_failure_key', { length: 128 }),
  ownerId:               int('owner_id').notNull(),
  createdAt:             timestamp('created_at').notNull().defaultNow(),
  updatedAt:             timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  deletedAt:             timestamp('deleted_at'),
});

export type SubscriptionRow = typeof subscriptions.$inferSelect;
export type NewSubscriptionRow = typeof subscriptions.$inferInsert;
