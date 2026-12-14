import { mysqlTable, int, varchar, timestamp } from 'drizzle-orm/mysql-core';

export const purchases = mysqlTable('purchases', {
  id:             int('id').autoincrement().primaryKey(),
  payerId:  int('payer_id').notNull(),
  productId:      int('product_id').notNull(),
  chargeId:       int('charge_id').notNull(),
  priceId:        int('price_id').notNull(),
  purchaseKey:    varchar('purchase_key', { length: 64 }).notNull().unique(),
  subscriptionId: int('subscription_id'),
  ownerId:        int('owner_id').notNull(),
  createdAt:      timestamp('created_at').notNull().defaultNow(),
  updatedAt:      timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  deletedAt:      timestamp('deleted_at'),
});

export type PurchaseRow = typeof purchases.$inferSelect;
export type NewPurchaseRow = typeof purchases.$inferInsert;
