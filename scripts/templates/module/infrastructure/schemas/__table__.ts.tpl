import { mysqlTable, int, varchar, timestamp } from 'drizzle-orm/mysql-core';

export const __table__ = mysqlTable('__table__', {
  id:        int('id').autoincrement().primaryKey(),
  name:      varchar('name', { length: 255 }).notNull(),
  ownerId:   int('owner_id').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  deletedAt: timestamp('deleted_at'),
});

export type __Model__Row = typeof __table__.$inferSelect;
export type New__Model__Row = typeof __table__.$inferInsert;
