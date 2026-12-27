import { mysqlTable, int, varchar, text, datetime, timestamp, index, uniqueIndex } from 'drizzle-orm/mysql-core';

// Hand-written (not generated): recurring schedules for the job queue.
export const job_schedules = mysqlTable('job_schedules', {
  id:              int('id').autoincrement().primaryKey(),
  scheduleKey:     varchar('schedule_key', { length: 200 }).notNull(),
  type:            varchar('type', { length: 100 }).notNull(),
  payload:         text('payload').notNull(),
  kind:            varchar('kind', { length: 16 }).notNull(),
  intervalMinutes: int('interval_minutes'),
  localTime:       varchar('local_time', { length: 5 }),
  timezone:        varchar('timezone', { length: 64 }),
  nextRunAt:       datetime('next_run_at', { fsp: 3 }).notNull(),
  createdAt:       timestamp('created_at').notNull().defaultNow(),
  updatedAt:       timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
}, (t) => [
  uniqueIndex('job_schedules_schedule_key_unique').on(t.scheduleKey),
  index('job_schedules_next_run_at_idx').on(t.nextRunAt),
]);

export type JobScheduleRow = typeof job_schedules.$inferSelect;
export type NewJobScheduleRow = typeof job_schedules.$inferInsert;
