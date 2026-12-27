import { mysqlTable, int, varchar, text, datetime, timestamp, index, uniqueIndex } from 'drizzle-orm/mysql-core';

// Hand-written (not generated): the queue's own table. See docs/system/ARCHITECTURE.md, "Background jobs".
// `datetime` (not `timestamp`) for the scheduling columns: MySQL converts `timestamp` through the
// session timezone and rejects times inside a clock-change gap. Read and written as UTC.
export const jobs = mysqlTable('jobs', {
  id:          int('id').autoincrement().primaryKey(),
  type:        varchar('type', { length: 100 }).notNull(),
  payload:     text('payload').notNull(),
  status:      varchar('status', { length: 16 }).notNull().default('waiting'),
  uniqueKey:   varchar('unique_key', { length: 255 }),
  waitingKey:  varchar('waiting_key', { length: 255 }),
  activeKey:   varchar('active_key', { length: 255 }),
  plannedAt:   datetime('planned_at', { fsp: 3 }).notNull(),
  runAt:       datetime('run_at', { fsp: 3 }).notNull(),
  attempts:    int('attempts').notNull().default(0),
  claimToken:  varchar('claim_token', { length: 36 }),
  lockedUntil: datetime('locked_until', { fsp: 3 }),
  lastError:   text('last_error'),
  finishedAt:  datetime('finished_at', { fsp: 3 }),
  createdAt:   timestamp('created_at').notNull().defaultNow(),
  updatedAt:   timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
}, (t) => [
  uniqueIndex('jobs_waiting_key_unique').on(t.waitingKey),
  uniqueIndex('jobs_active_key_unique').on(t.activeKey),
  index('jobs_status_run_at_idx').on(t.status, t.runAt),
  index('jobs_status_locked_until_idx').on(t.status, t.lockedUntil),
]);

export type JobRow = typeof jobs.$inferSelect;
export type NewJobRow = typeof jobs.$inferInsert;
