import { mysqlTable, int, varchar, text, timestamp } from 'drizzle-orm/mysql-core';

export const products = mysqlTable('products', {
  id:                  int('id').autoincrement().primaryKey(),
  key:                 varchar('key', { length: 64 }).notNull(),
  name:                varchar('name', { length: 255 }).notNull(),
  description:         text('description'),
  ownerKey:            varchar('owner_key', { length: 80 }).unique(),
  ownerId:             int('owner_id').notNull(),
  createdAt:           timestamp('created_at').notNull().defaultNow(),
  updatedAt:           timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  deletedAt:           timestamp('deleted_at'),
});

export type ProductRow = typeof products.$inferSelect;
export type NewProductRow = typeof products.$inferInsert;
