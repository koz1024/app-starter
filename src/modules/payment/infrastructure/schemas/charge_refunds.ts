import { mysqlTable, int, varchar, timestamp } from 'drizzle-orm/mysql-core';

export const charge_refunds = mysqlTable('charge_refunds', {
  id:                int('id').autoincrement().primaryKey(),
  chargeId:          int('charge_id').notNull(),
  chargeItemId:      int('charge_item_id'),
  amount:            varchar('amount', { length: 255 }).notNull(),
  source:            varchar('source', { length: 8 }).notNull(),
  status:            varchar('status', { length: 16 }).notNull().default('pending'),
  providerReference: varchar('provider_reference', { length: 255 }),
  ownerId:           int('owner_id').notNull(),
  createdAt:         timestamp('created_at').notNull().defaultNow(),
  updatedAt:         timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
});

export type ChargeRefundRow = typeof charge_refunds.$inferSelect;
export type NewChargeRefundRow = typeof charge_refunds.$inferInsert;
