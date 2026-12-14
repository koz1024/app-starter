import { mysqlTable, int, varchar, text, timestamp } from 'drizzle-orm/mysql-core';

export const charge_events = mysqlTable('charge_events', {
  id:        int('id').autoincrement().primaryKey(),
  chargeId:  int('charge_id').notNull(),
  type:      varchar('type', { length: 255 }).notNull(),
  payload:   text('payload').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
});

export type ChargeEventRow = typeof charge_events.$inferSelect;
export type NewChargeEventRow = typeof charge_events.$inferInsert;
