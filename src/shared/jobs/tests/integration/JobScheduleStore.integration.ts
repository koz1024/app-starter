/**
 * Real-SQL checks for `JobScheduleStore`: saving without moving the next run, enqueueing each
 * planned time once under two processes, a late run once, and clock changes through the `datetime` columns.
 * Not a unit test (`.integration.ts`). Needs DATABASE_URL pointing at a throwaway database with the migrations:
 *   DATABASE_URL=… node --import tsx --test "src/**\/tests/integration/**\/*.integration.ts"
 * Job types are named `test.…`, so a running app (which knows none of them) never touches these rows.
 */
import 'reflect-metadata';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createPool, type Pool } from 'mysql2/promise';
import { drizzle } from 'drizzle-orm/mysql2';
import { eq, like } from 'drizzle-orm';
import type { AppDb } from '../../../persistence/db';
import { JobScheduleStore } from '../../infrastructure/stores/JobScheduleStore';
import { JobStore } from '../../infrastructure/stores/JobStore';
import { jobs } from '../../infrastructure/schemas/jobs';
import { job_schedules } from '../../infrastructure/schemas/job_schedules';
import type { Recurrence } from '../../jobTypes';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
if (url.includes(':3306')) throw new Error('Refusing to run against port 3306');

const RUN = randomUUID().slice(0, 8);
const PREFIX = `test.sched.${RUN}.`;
let seq = 0;
const newType = () => `${PREFIX}${++seq}`;

let pool: Pool;
let pool2: Pool;
let db: AppDb;
let schedules: JobScheduleStore;
let schedules2: JobScheduleStore;
let jobStore: JobStore;

before(() => {
  pool = createPool(url);
  pool2 = createPool(url);
  db = drizzle(pool);
  schedules = new JobScheduleStore(db);
  schedules2 = new JobScheduleStore(drizzle(pool2));
  jobStore = new JobStore(db);
});

after(async () => {
  await db.delete(jobs).where(like(jobs.type, `${PREFIX}%`));
  await db.delete(job_schedules).where(like(job_schedules.type, `${PREFIX}%`));
  await pool.end();
  await pool2.end();
});

const iso = (s: string) => new Date(s);
const MIN = 60_000;
const scheduleRow = async (key: string) =>
  (await db.select().from(job_schedules).where(eq(job_schedules.scheduleKey, key)))[0]!;
/**
 * `enqueueDue` skips rows another process has locked (even one only scanning them), so a pass can return 0 for a
 * due schedule while other test files run in parallel; the next pass takes it. Tries again, up to 20 times, while 0.
 * Only for calls that must add one job: a call that adds one never repeats.
 */
async function dueOnce(types: string[], now: Date): Promise<number> {
  for (let i = 0; i < 20; i++) {
    const added = await schedules.enqueueDue(types, now);
    if (added > 0) return added;
    await new Promise((r) => setTimeout(r, 50));
  }
  return 0;
}
const jobsOf = (type: string) => db.select().from(jobs).where(eq(jobs.type, type)).orderBy(jobs.id);

describe('C5 save', () => {
  it('a new interval schedule first runs one interval after now', async () => {
    const type = newType();
    const key = `${type}:a`;
    await schedules.save({ key, type, payload: { n: 1 }, recurrence: { kind: 'interval', minutes: 15 } }, iso('2027-01-10T10:00:00Z'));
    const r = await scheduleRow(key);
    assert.equal(r.nextRunAt.getTime(), iso('2027-01-10T10:15:00Z').getTime());
    assert.equal(r.kind, 'interval');
    assert.equal(r.intervalMinutes, 15);
    assert.equal(r.payload, '{"n":1}');
  });

  it('saving an unchanged recurrence keeps nextRunAt (but updates the payload); a changed one recalculates', async () => {
    const type = newType();
    const key = `${type}:b`;
    const rec: Recurrence = { kind: 'interval', minutes: 15 };
    await schedules.save({ key, type, payload: { v: 1 }, recurrence: rec }, iso('2027-01-10T10:00:00Z'));
    await schedules.save({ key, type, payload: { v: 2 }, recurrence: rec }, iso('2027-01-10T10:10:00Z'));
    let r = await scheduleRow(key);
    assert.equal(r.nextRunAt.getTime(), iso('2027-01-10T10:15:00Z').getTime(), 'a restart must not postpone a run');
    assert.equal(r.payload, '{"v":2}');
    await schedules.save({ key, type, payload: { v: 2 }, recurrence: { kind: 'interval', minutes: 30 } }, iso('2027-01-10T10:10:00Z'));
    r = await scheduleRow(key);
    assert.equal(r.nextRunAt.getTime(), iso('2027-01-10T10:40:00Z').getTime());
    assert.equal(r.intervalMinutes, 30);
    // changing the kind clears the columns of the old kind
    await schedules.save({ key, type, payload: {}, recurrence: { kind: 'daily', at: '08:00', timezone: 'Europe/Prague' } }, iso('2027-01-10T10:10:00Z'));
    r = await scheduleRow(key);
    assert.equal(r.kind, 'daily');
    assert.equal(r.intervalMinutes, null);
    assert.equal(r.localTime, '08:00');
    assert.equal(r.nextRunAt.getTime(), iso('2027-01-11T07:00:00Z').getTime());
    // a changed timezone or time recalculates too
    await schedules.save({ key, type, payload: {}, recurrence: { kind: 'daily', at: '08:00', timezone: 'America/New_York' } }, iso('2027-01-10T10:10:00Z'));
    assert.equal((await scheduleRow(key)).nextRunAt.getTime(), iso('2027-01-10T13:00:00Z').getTime());
  });

  it('two processes saving one new key at once leave one schedule', async () => {
    const type = newType();
    const key = `${type}:race`;
    const input = { key, type, payload: {}, recurrence: { kind: 'interval', minutes: 5 } as Recurrence };
    await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 ? schedules : schedules2).save(input, iso('2027-01-10T10:00:00Z'))));
    const rows = await db.select().from(job_schedules).where(eq(job_schedules.scheduleKey, key));
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.nextRunAt.getTime(), iso('2027-01-10T10:05:00Z').getTime());
  });

  it('remove deletes the schedule, once', async () => {
    const type = newType();
    const key = `${type}:rm`;
    await schedules.save({ key, type, payload: {}, recurrence: { kind: 'interval', minutes: 5 } }, iso('2027-01-10T10:00:00Z'));
    assert.equal(await schedules.remove(key), true);
    assert.equal(await schedules.remove(key), false);
    assert.equal(await schedules.enqueueDue([type], iso('2027-02-10T10:00:00Z')), 0);
  });
});

describe('C5 enqueueDue', () => {
  it('adds one job at the due time, planned at the schedule time, and moves the next run on', async () => {
    const type = newType();
    const key = `${type}:i`;
    await schedules.save({ key, type, payload: { u: 5 }, recurrence: { kind: 'interval', minutes: 15 } }, iso('2027-01-10T10:00:00Z'));
    assert.equal(await schedules.enqueueDue([type], iso('2027-01-10T10:14:59Z')), 0, 'not due yet');
    assert.equal(await dueOnce([type], iso('2027-01-10T10:15:02Z')), 1);
    const [job] = await jobsOf(type);
    assert.equal(job!.plannedAt.getTime(), iso('2027-01-10T10:15:00Z').getTime());
    assert.equal(job!.runAt.getTime(), iso('2027-01-10T10:15:02Z').getTime());
    assert.equal(job!.uniqueKey, `schedule:${key}`);
    assert.equal(job!.payload, '{"u":5}');
    assert.equal((await scheduleRow(key)).nextRunAt.getTime(), iso('2027-01-10T10:30:00Z').getTime());
    assert.equal(await schedules.enqueueDue([type], iso('2027-01-10T10:15:05Z')), 0, 'the same time is not enqueued twice');
  });

  it('only schedules of the given types are enqueued', async () => {
    const type = newType();
    const key = `${type}:t`;
    await schedules.save({ key, type, payload: {}, recurrence: { kind: 'interval', minutes: 1 } }, iso('2027-01-10T10:00:00Z'));
    assert.equal(await schedules.enqueueDue([], iso('2027-01-10T11:00:00Z')), 0);
    assert.equal(await schedules.enqueueDue([newType()], iso('2027-01-10T11:00:00Z')), 0);
    assert.equal((await jobsOf(type)).length, 0);
    assert.equal(await dueOnce([type], iso('2027-01-10T11:00:00Z')), 1);
  });

  it('two processes polling at once enqueue each planned time once, for many schedules', async () => {
    const type = newType();
    const keys = Array.from({ length: 60 }, (_, i) => `${type}:m${i}`);
    for (const key of keys) {
      await schedules.save({ key, type, payload: {}, recurrence: { kind: 'interval', minutes: 10 } }, iso('2027-01-10T10:00:00Z'));
    }
    const now = iso('2027-01-10T10:10:01Z');
    // A pass may take at most 50 schedules (and may lock more while sorting), so a few passes are needed;
    // what matters is that however many run at once, every planned time is enqueued exactly once.
    let added = 0;
    for (let round = 0; round < 5 && added < 60; round++) {
      const counts = await Promise.all(
        Array.from({ length: 8 }, (_, i) => (i % 2 ? schedules : schedules2).enqueueDue([type], now)),
      );
      added += counts.reduce((a, b) => a + b, 0);
    }
    assert.equal(added, 60);
    const all = await jobsOf(type);
    assert.equal(all.length, 60);
    assert.equal(new Set(all.map((j) => j.uniqueKey)).size, 60);
    // and again: nothing new
    assert.equal(await schedules.enqueueDue([type], now), 0);
  });

  it('after downtime a missed schedule runs once, late, with the most recent missed time', async () => {
    const type = newType();
    const key = `${type}:late`;
    await schedules.save({ key, type, payload: {}, recurrence: { kind: 'interval', minutes: 10 } }, iso('2027-01-10T10:00:00Z'));
    const now = iso('2027-01-10T14:07:00Z'); // first run was due 10:10; 23 further steps missed
    assert.equal(await schedules.enqueueDue([type], now), 1);
    const all = await jobsOf(type);
    assert.equal(all.length, 1);
    assert.equal(all[0]!.plannedAt.getTime(), iso('2027-01-10T14:00:00Z').getTime());
    assert.equal((await scheduleRow(key)).nextRunAt.getTime(), iso('2027-01-10T14:10:00Z').getTime());
  });

  it('a daily schedule missed for several days runs once with the latest day', async () => {
    const type = newType();
    const key = `${type}:days`;
    await schedules.save({ key, type, payload: {}, recurrence: { kind: 'daily', at: '09:00', timezone: 'Europe/Prague' } }, iso('2027-01-10T10:00:00Z'));
    assert.equal((await scheduleRow(key)).nextRunAt.getTime(), iso('2027-01-11T08:00:00Z').getTime());
    assert.equal(await dueOnce([type], iso('2027-01-15T12:00:00Z')), 1);
    const all = await jobsOf(type);
    assert.equal(all.length, 1);
    assert.equal(all[0]!.plannedAt.getTime(), iso('2027-01-15T08:00:00Z').getTime());
    assert.equal((await scheduleRow(key)).nextRunAt.getTime(), iso('2027-01-16T08:00:00Z').getTime());
  });

  it('when the previous run is still waiting (also retrying) the new run is skipped, but the schedule moves on', async () => {
    const type = newType();
    const key = `${type}:skip`;
    await schedules.save({ key, type, payload: {}, recurrence: { kind: 'interval', minutes: 10 } }, iso('2027-01-10T10:00:00Z'));
    assert.equal(await dueOnce([type], iso('2027-01-10T10:10:01Z')), 1);
    assert.equal(await schedules.enqueueDue([type], iso('2027-01-10T10:20:01Z')), 0, 'previous run still waiting');
    assert.equal((await scheduleRow(key)).nextRunAt.getTime(), iso('2027-01-10T10:30:00Z').getTime());
    assert.equal((await jobsOf(type)).length, 1);
    // claimed, failed, waiting for a retry: still counts as waiting
    const [claimed] = await jobStore.claim([type], 1, iso('2027-01-10T10:20:02Z'), 60_000);
    await jobStore.retryLater(claimed!, iso('2027-01-10T20:00:00Z'), 'Error: x');
    assert.equal(await schedules.enqueueDue([type], iso('2027-01-10T10:30:01Z')), 0, 'previous run retrying');
    assert.equal((await jobsOf(type)).length, 1);
  });

  it('when the previous run is running the new one is added and starts after it; two never overlap', async () => {
    const type = newType();
    const key = `${type}:over`;
    await schedules.save({ key, type, payload: {}, recurrence: { kind: 'interval', minutes: 10 } }, iso('2027-01-10T10:00:00Z'));
    assert.equal(await dueOnce([type], iso('2027-01-10T10:10:01Z')), 1);
    const [first] = await jobStore.claim([type], 5, iso('2027-01-10T10:10:02Z'), 600_000);
    assert.equal(await dueOnce([type], iso('2027-01-10T10:20:01Z')), 1);
    assert.equal((await jobsOf(type)).length, 2);
    assert.deepEqual(await jobStore.claim([type], 5, iso('2027-01-10T10:20:02Z'), 600_000), []);
    // a third one is skipped: the second is waiting
    assert.equal(await schedules.enqueueDue([type], iso('2027-01-10T10:30:01Z')), 0);
    await jobStore.succeed(first!, iso('2027-01-10T10:30:02Z'));
    const next = await jobStore.claim([type], 5, iso('2027-01-10T10:30:03Z'), 600_000);
    assert.equal(next.length, 1);
    assert.equal(next[0]!.plannedAt.getTime(), iso('2027-01-10T10:20:00Z').getTime());
  });

  it('the Prague spring gap runs once, shifted forward (03:30 local), and the day after at 02:30', async () => {
    const type = newType();
    const key = `${type}:spring`;
    await schedules.save({ key, type, payload: {}, recurrence: { kind: 'daily', at: '02:30', timezone: 'Europe/Prague' } }, iso('2027-03-27T12:00:00Z'));
    assert.equal((await scheduleRow(key)).nextRunAt.getTime(), iso('2027-03-28T01:30:00Z').getTime());
    assert.equal(await schedules.enqueueDue([type], iso('2027-03-28T01:29:59Z')), 0);
    assert.equal(await dueOnce([type], iso('2027-03-28T01:30:01Z')), 1);
    assert.equal((await jobsOf(type))[0]!.plannedAt.getTime(), iso('2027-03-28T01:30:00Z').getTime());
    assert.equal((await scheduleRow(key)).nextRunAt.getTime(), iso('2027-03-29T00:30:00Z').getTime());
  });

  it('the Prague autumn repeat runs once, at its first occurrence', async () => {
    const type = newType();
    const key = `${type}:autumn`;
    await schedules.save({ key, type, payload: {}, recurrence: { kind: 'daily', at: '02:30', timezone: 'Europe/Prague' } }, iso('2027-10-30T12:00:00Z'));
    assert.equal((await scheduleRow(key)).nextRunAt.getTime(), iso('2027-10-31T00:30:00Z').getTime());
    assert.equal(await dueOnce([type], iso('2027-10-31T00:30:01Z')), 1);
    // the repeated 02:30 (01:30Z) must not run again
    assert.equal(await schedules.enqueueDue([type], iso('2027-10-31T01:30:01Z')), 0);
    assert.equal((await jobsOf(type)).length, 1);
    assert.equal((await scheduleRow(key)).nextRunAt.getTime(), iso('2027-11-01T01:30:00Z').getTime());
  });
});
