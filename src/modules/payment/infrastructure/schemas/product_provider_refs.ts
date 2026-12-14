import { mysqlTable, int, varchar, timestamp } from 'drizzle-orm/mysql-core';

export const product_provider_refs = mysqlTable('product_provider_refs', {
  id:               int('id').autoincrement().primaryKey(),
  productId:        int('product_id').notNull(),
  providerId:       int('provider_id').notNull(),
  refKey:           varchar('ref_key', { length: 32 }).notNull().unique(),
  productReference: varchar('product_reference', { length: 255 }).notNull(),
  ownerId:          int('owner_id').notNull(),
  createdAt:        timestamp('created_at').notNull().defaultNow(),
  updatedAt:        timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  deletedAt:        timestamp('deleted_at'),
});

export type ProductProviderRefRow = typeof product_provider_refs.$inferSelect;
export type NewProductProviderRefRow = typeof product_provider_refs.$inferInsert;
