import { mysqlTable, int, varchar, text, timestamp } from 'drizzle-orm/mysql-core';

export const charges = mysqlTable('charges', {
  id:                int('id').autoincrement().primaryKey(),
  contextType:       varchar('context_type', { length: 32 }).notNull(),
  contextId:         int('context_id').notNull(),
  metadata:          text('metadata').notNull(),
  payerId:     int('payer_id').notNull(),
  priceId:           int('price_id').notNull(),
  providerId:        int('provider_id').notNull(),
  amount:            varchar('amount', { length: 255 }).notNull(),
  currencyCode:      varchar('currency_code', { length: 3 }).notNull(),
  status:            varchar('status', { length: 255 }).notNull().default('pending'),
  kind:              varchar('kind', { length: 16 }).notNull().default('checkout'),
  providerReference: varchar('provider_reference', { length: 255 }),
  paymentReference:  varchar('payment_reference', { length: 255 }),
  refundState:       varchar('refund_state', { length: 16 }).notNull().default('none'),
  paidAt:            timestamp('paid_at'),
  subscriptionId:    int('subscription_id'),
  ownerId:           int('owner_id').notNull(),
  createdAt:         timestamp('created_at').notNull().defaultNow(),
  updatedAt:         timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  deletedAt:         timestamp('deleted_at'),
});

export type ChargeRow = typeof charges.$inferSelect;
export type NewChargeRow = typeof charges.$inferInsert;
