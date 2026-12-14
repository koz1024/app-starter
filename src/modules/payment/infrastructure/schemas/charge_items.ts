import { mysqlTable, int, varchar, timestamp } from 'drizzle-orm/mysql-core';

export const charge_items = mysqlTable('charge_items', {
  id:         int('id').autoincrement().primaryKey(),
  chargeId:   int('charge_id').notNull(),
  priceId:    int('price_id').notNull(),
  productId:  int('product_id').notNull(),
  amount:     varchar('amount', { length: 255 }).notNull(),
  position:   int('position').notNull().default(0),
  refundedAt: timestamp('refunded_at'),
  createdAt:  timestamp('created_at').notNull().defaultNow(),
  updatedAt:  timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
});

export type ChargeItemRow = typeof charge_items.$inferSelect;
export type NewChargeItemRow = typeof charge_items.$inferInsert;
