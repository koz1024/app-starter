import { mysqlTable, int, varchar, text, timestamp } from 'drizzle-orm/mysql-core';

export const integrations = mysqlTable('integrations', {
  id:         int('id').autoincrement().primaryKey(),
  name:       varchar('name', { length: 255 }).notNull(),
  type:       varchar('type', { length: 255 }).notNull(),
  settings:   text('settings').notNull(),
  secret:     text('secret').notNull(),
  secretHint: varchar('secret_hint', { length: 255 }).notNull(),
  ownerId:    int('owner_id').notNull(),
  createdAt:  timestamp('created_at').notNull().defaultNow(),
  updatedAt:  timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  deletedAt:  timestamp('deleted_at'),
});

export type IntegrationRow = typeof integrations.$inferSelect;
export type NewIntegrationRow = typeof integrations.$inferInsert;
