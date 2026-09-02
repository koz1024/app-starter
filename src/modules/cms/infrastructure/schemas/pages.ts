import { mysqlTable, int, varchar, boolean, text, timestamp } from 'drizzle-orm/mysql-core';

export const pages = mysqlTable('pages', {
  id:        int('id').autoincrement().primaryKey(),
  slug:      varchar('slug', { length: 255 }).notNull().unique(),
  title:     varchar('title', { length: 255 }).notNull(),
  content:   text('content').notNull(),
  published: boolean('published').notNull().default(false),
  authorId:  int('author_id').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  deletedAt: timestamp('deleted_at'),
});

export type PageRow = typeof pages.$inferSelect;
export type NewPageRow = typeof pages.$inferInsert;
