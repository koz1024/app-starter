import { Inject, Injectable } from '@nestjs/common';
import { asc, eq, inArray, and, lte } from 'drizzle-orm';
import { APP_DB } from '../../../persistence/PersistenceModule';
import type { AppDb } from '../../../persistence/db';
import { isDuplicateKeyError } from '../../../persistence/isDuplicateKeyError';
import type { Recurrence, ScheduleInput } from '../../jobTypes';
import { latestDue, nextRun } from '../../recurrence';
import { jobs } from '../schemas/jobs';
import { job_schedules, type JobScheduleRow } from '../schemas/job_schedules';

const DUE_BATCH = 50;

/** Columns that hold a recurrence, and back. */
function recurrenceColumns(r: Recurrence) {
  return r.kind === 'interval'
    ? { kind: 'interval', intervalMinutes: r.minutes, localTime: null, timezone: null }
    : { kind: 'daily', intervalMinutes: null, localTime: r.at, timezone: r.timezone };
}

function recurrenceOf(row: JobScheduleRow): Recurrence {
  return row.kind === 'interval'
    ? { kind: 'interval', minutes: row.intervalMinutes ?? 0 }
    : { kind: 'daily', at: row.localTime ?? '', timezone: row.timezone ?? '' };
}

@Injectable()
export class JobScheduleStore {
  constructor(@Inject(APP_DB) private readonly db: AppDb) {}

  /**
   * Inserts the schedule or updates the existing one. `nextRunAt` is recalculated only when the recurrence changed,
   * so calling this at every start neither postpones a run nor loses a missed one.
   */
  async save(input: ScheduleInput, now: Date): Promise<void> {
    const columns = recurrenceColumns(input.recurrence);
    const payload = JSON.stringify(input.payload);
    for (let attempt = 0; ; attempt++) {
      try {
        await this.db.transaction(
          async (tx) => {
            const found = await tx
              .select()
              .from(job_schedules)
              .where(eq(job_schedules.scheduleKey, input.key))
              .limit(1)
              .for('update');
            const existing = found[0];
            if (!existing) {
              await tx.insert(job_schedules).values({
                scheduleKey: input.key,
                type: input.type,
                payload,
                ...columns,
                nextRunAt: nextRun(input.recurrence, now),
              });
              return;
            }
            const changed =
              existing.kind !== columns.kind ||
              existing.intervalMinutes !== columns.intervalMinutes ||
              existing.localTime !== columns.localTime ||
              existing.timezone !== columns.timezone;
            await tx
              .update(job_schedules)
              .set({
                type: input.type,
                payload,
                ...columns,
                ...(changed ? { nextRunAt: nextRun(input.recurrence, now) } : {}),
              })
              .where(eq(job_schedules.id, existing.id));
          },
          { isolationLevel: 'read committed' },
        );
        return;
      } catch (error) {
        // Two processes inserting the same new key at once: the loser retries as an update.
        if (attempt === 0 && isDuplicateKeyError(error)) continue;
        throw error;
      }
    }
  }

  async remove(key: string): Promise<boolean> {
    const result = await this.db.delete(job_schedules).where(eq(job_schedules.scheduleKey, key));
    return result[0].affectedRows > 0;
  }

  /**
   * Enqueues one job for each due schedule (of `types`) and moves its `nextRunAt` on, in one transaction, so each
   * planned time is enqueued once however many processes run. A schedule whose previous run is still waiting adds
   * nothing. Returns how many jobs were added.
   */
  async enqueueDue(types: string[], now: Date): Promise<number> {
    if (types.length === 0) return 0;
    return this.db.transaction(
      async (tx) => {
        const due = await tx
          .select()
          .from(job_schedules)
          .where(and(lte(job_schedules.nextRunAt, now), inArray(job_schedules.type, types)))
          .orderBy(asc(job_schedules.nextRunAt))
          .limit(DUE_BATCH)
          .for('update', { skipLocked: true });
        let added = 0;
        for (const row of due) {
          const recurrence = recurrenceOf(row);
          const plannedAt = latestDue(recurrence, row.nextRunAt, now);
          const key = `schedule:${row.scheduleKey}`;
          try {
            await tx.insert(jobs).values({
              type: row.type,
              payload: row.payload,
              uniqueKey: key,
              waitingKey: key,
              plannedAt,
              runAt: now,
            });
            added++;
          } catch (error) {
            if (!isDuplicateKeyError(error)) throw error; // duplicate: the previous run is still waiting
          }
          await tx
            .update(job_schedules)
            .set({ nextRunAt: nextRun(recurrence, plannedAt) })
            .where(eq(job_schedules.id, row.id));
        }
        return added;
      },
      { isolationLevel: 'read committed' },
    );
  }
}
