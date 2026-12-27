/**
 * Real-SQL checks for `JobStore`: the unique waiting/active keys, claiming under concurrency,
 * taking over expired claims, retrying dead jobs, and rows being kept. Not a unit test (`.integration.ts`).
 * Needs DATABASE_URL pointing at a throwaway database with the migrations applied:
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
import { JobStore } from '../../infrastructure/stores/JobStore';
import { jobs } from '../../infrastructure/schemas/jobs';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
if (url.includes(':3306')) throw new Error('Refusing to run against port 3306');

const RUN = randomUUID().slice(0, 8);
const PREFIX = `test.store.${RUN}.`;
let seq = 0;
const newType = () => `${PREFIX}${++seq}`;

let pool: Pool;
let pool2: Pool;
let db: AppDb;
let store: JobStore;
let store2: JobStore;

before(() => {
  pool = createPool(url);
  pool2 = createPool(url);
  db = drizzle(pool);
  store = new JobStore(db);
  store2 = new JobStore(drizzle(pool2));
});

after(async () => {
  await db.delete(jobs).where(like(jobs.type, `${PREFIX}%`));
  await pool.end();
  await pool2.end();
});

const T0 = new Date('2027-01-10T10:00:00.000Z');
const at = (ms: number) => new Date(T0.getTime() + ms);

function row(type: string, key: string | null = null, runAt: Date = T0, payload: object = {}) {
  return { type, payload: JSON.stringify(payload), uniqueKey: key, waitingKey: key, plannedAt: runAt, runAt };
}
const get = async (id: number) => (await db.select().from(jobs).where(eq(jobs.id, id)))[0]!;
const ok = (id: number | null): number => {
  assert.notEqual(id, null);
  return id as number;
};

describe('C1 unique key', () => {
  it('a second job with a waiting key is refused and the waiting one keeps its payload', async () => {
    const type = newType();
    const first = ok(await store.insert(row(type, `${type}:k`, T0, { v: 1 })));
    assert.equal(await store.insert(row(type, `${type}:k`, at(5000), { v: 2 })), null);
    const kept = await get(first);
    assert.equal(kept.payload, '{"v":1}');
    assert.equal(kept.runAt.getTime(), T0.getTime());
  });

  it('parallel inserts of one key add exactly one job', async () => {
    const type = newType();
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => (i % 2 ? store : store2).insert(row(type, `${type}:p`))),
    );
    assert.equal(results.filter((r) => r !== null).length, 1);
  });

  it('jobs without a key, or with different keys, are all added', async () => {
    const type = newType();
    assert.notEqual(await store.insert(row(type)), null);
    assert.notEqual(await store.insert(row(type)), null);
    assert.notEqual(await store.insert(row(type, `${type}:a`)), null);
    assert.notEqual(await store.insert(row(type, `${type}:b`)), null);
  });

  it('keeps the millisecond planned time and the JSON payload through claim', async () => {
    const type = newType();
    const planned = new Date('2027-03-28T01:30:00.123Z'); // inside Prague's clock-change gap
    ok(await store.insert(row(type, null, planned, { a: [1, { b: 'x' }] })));
    const [job] = await store.claim([type], 1, new Date(planned.getTime() + 1000), 60_000);
    assert.equal(job!.plannedAt.getTime(), planned.getTime());
    assert.deepEqual(job!.payload, { a: [1, { b: 'x' }] });
    assert.equal(job!.attempt, 1);
  });

  it('while one is running another is added, and it starts only after the first succeeded', async () => {
    const type = newType();
    const key = `${type}:run`;
    const a = ok(await store.insert(row(type, key)));
    const [claimedA] = await store.claim([type], 5, T0, 60_000);
    assert.equal(claimedA!.id, a);
    const b = ok(await store.insert(row(type, key, at(1000), { second: true })));
    assert.equal(await store.insert(row(type, key)), null, 'only one more may wait');
    assert.deepEqual(await store.claim([type], 5, at(2000), 60_000), [], 'blocked while the first runs');
    assert.equal(await store.succeed(claimedA!, at(2000)), true);
    const next = await store.claim([type], 5, at(2000), 60_000);
    assert.deepEqual(next.map((j) => j.id), [b]);
    assert.deepEqual(next[0]!.payload, { second: true });
  });

  it('while one is running another waits for it also when the first one dies', async () => {
    const type = newType();
    const key = `${type}:dead`;
    ok(await store.insert(row(type, key)));
    const [first] = await store.claim([type], 1, T0, 60_000);
    const b = ok(await store.insert(row(type, key)));
    assert.deepEqual(await store.claim([type], 5, T0, 60_000), []);
    assert.equal(await store.bury(first!, at(10), 'boom'), true);
    assert.deepEqual((await store.claim([type], 5, at(20), 60_000)).map((j) => j.id), [b]);
  });

  it('a failing first job keeps its turn through its retries; the second stays behind it', async () => {
    const type = newType();
    const key = `${type}:order`;
    const a = ok(await store.insert(row(type, key)));
    const [claimedA] = await store.claim([type], 1, T0, 60_000);
    const b = ok(await store.insert(row(type, key, at(100))));
    assert.equal(await store.retryLater(claimedA!, at(1000), 'Error: first failure'), true);
    const rowA = await get(a);
    assert.equal(rowA.status, 'waiting');
    assert.equal(rowA.lastError, 'Error: first failure');
    assert.equal(rowA.claimToken, null);
    assert.equal(rowA.attempts, 1);
    // not yet due: nothing may start, in particular not the second job
    assert.deepEqual(await store.claim([type], 5, at(500), 60_000), []);
    // due: only the first, again, even though both are waiting
    const again = await store.claim([type], 5, at(1500), 60_000);
    assert.deepEqual(again.map((j) => j.id), [a]);
    assert.equal(again[0]!.attempt, 2);
    assert.equal(await store.insert(row(type, key)), null, 'the second slot is still taken');
    assert.equal(await store.succeed(again[0]!, at(2000)), true);
    assert.deepEqual((await store.claim([type], 5, at(2000), 60_000)).map((j) => j.id), [b]);
  });

  it('a job waiting between retries still counts as the waiting one for its key', async () => {
    const type = newType();
    const key = `${type}:between`;
    ok(await store.insert(row(type, key)));
    const [claimed] = await store.claim([type], 1, T0, 60_000);
    assert.equal(await store.retryLater(claimed!, at(60_000), 'Error: x'), true);
    assert.equal(await store.insert(row(type, key)), null);
  });
});

describe('C2 one claimer', () => {
  it('two stores claiming 200 jobs in parallel claim each job once', async () => {
    const type = newType();
    await db.insert(jobs).values(Array.from({ length: 200 }, (_, i) => row(type, null, at(i), { i })));
    const loop = async (s: JobStore) => {
      const mine: number[] = [];
      for (;;) {
        const got = await s.claim([type], 7, at(10_000), 60_000);
        if (got.length === 0) break;
        mine.push(...got.map((j) => j.id));
      }
      return mine;
    };
    const [x, y] = await Promise.all([loop(store), loop(store2)]);
    const all = [...x, ...y];
    assert.equal(all.length, 200);
    assert.equal(new Set(all).size, 200);
    assert.ok(x.length > 0 && y.length > 0, `both stores took part (${x.length}/${y.length})`);
    const rows = await db.select().from(jobs).where(eq(jobs.type, type));
    assert.ok(rows.every((r) => r.status === 'running' && r.attempts === 1 && r.claimToken));
  });

  it('claims in run-time order, respects limit, due time and type, and nothing for no types', async () => {
    const type = newType();
    const other = newType();
    const c = ok(await store.insert(row(type, null, at(300))));
    const a = ok(await store.insert(row(type, null, at(100))));
    const b = ok(await store.insert(row(type, null, at(200))));
    const future = ok(await store.insert(row(type, null, at(9_000_000))));
    const o = ok(await store.insert(row(other, null, at(1))));
    assert.deepEqual(await store.claim([], 5, at(1000), 1000), []);
    assert.deepEqual(await store.claim([type], 0, at(1000), 1000), []);
    assert.deepEqual((await store.claim([type], 2, at(1000), 60_000)).map((j) => j.id), [a, b]);
    assert.deepEqual((await store.claim([type], 5, at(1000), 60_000)).map((j) => j.id), [c]);
    assert.equal((await get(future)).status, 'waiting');
    assert.equal((await get(o)).status, 'waiting');
  });
});

describe('C4 expired claims', () => {
  it('an expired claim is taken back, the cut-off try counts, and the late result is ignored', async () => {
    const type = newType();
    const id = ok(await store.insert(row(type)));
    const [first] = await store.claim([type], 1, T0, 1000);
    assert.equal(first!.attempt, 1);
    assert.deepEqual(await store.releaseExpired([type], at(500), () => 8), [], 'not expired yet');
    assert.deepEqual(await store.releaseExpired([type], at(2000), () => 8), [{ id, type, payload: {}, dead: false }]);
    const released = await get(id);
    assert.equal(released.status, 'waiting');
    assert.equal(released.attempts, 1);
    assert.equal(released.lastError, 'The worker stopped before the job finished');
    assert.equal(released.runAt.getTime(), at(2000).getTime());
    // the first worker comes back late: its result must not change anything
    assert.equal(await store.succeed(first!, at(2100)), false);
    assert.equal(await store.bury(first!, at(2100), 'late'), false);
    assert.equal(await store.retryLater(first!, at(9000), 'late'), false);
    assert.equal((await get(id)).status, 'waiting');
    const [second] = await store.claim([type], 1, at(2200), 60_000);
    assert.equal(second!.attempt, 2);
    assert.equal(await store.succeed(first!, at(2300)), false, 'old token still refused after the new claim');
    assert.equal(await store.succeed(second!, at(2300)), true);
    assert.equal((await get(id)).status, 'succeeded');
  });

  it('with no tries left the job is dead, its keys are freed', async () => {
    const type = newType();
    const key = `${type}:k`;
    const id = ok(await store.insert(row(type, key)));
    await store.claim([type], 1, T0, 1000);
    assert.deepEqual(await store.releaseExpired([type], at(5000), () => 1), [{ id, type, payload: {}, dead: true }]);
    const dead = await get(id);
    assert.equal(dead.status, 'dead');
    assert.equal(dead.lastError, 'The worker stopped before the job finished');
    assert.ok(dead.finishedAt);
    assert.equal(dead.activeKey, null);
    assert.equal(dead.waitingKey, null);
    const next = ok(await store.insert(row(type, key)));
    assert.deepEqual((await store.claim([type], 1, at(6000), 1000)).map((j) => j.id), [next]);
  });

  it('a renewed claim is not taken back; a wrong token renews nothing; other types are left alone', async () => {
    const type = newType();
    const otherType = newType();
    const id = ok(await store.insert(row(type)));
    const other = ok(await store.insert(row(otherType)));
    const [claimed] = await store.claim([type], 1, T0, 1000);
    await store.claim([otherType], 1, T0, 1000);
    await store.renew(['not-a-token'], at(100_000));
    assert.equal((await get(id)).lockedUntil!.getTime(), at(1000).getTime());
    await store.renew([claimed!.claimToken], at(60_000));
    assert.deepEqual(await store.releaseExpired([type], at(5000), () => 8), []);
    assert.equal((await get(id)).status, 'running');
    assert.deepEqual(await store.releaseExpired([type], at(61_000), () => 8), [{ id, type, payload: {}, dead: false }]);
    assert.equal((await get(other)).status, 'running', 'a type not asked for is not released');
  });

  it('a taken-back job keeps its turn before a job waiting behind it', async () => {
    const type = newType();
    const key = `${type}:k`;
    const a = ok(await store.insert(row(type, key)));
    await store.claim([type], 1, T0, 1000);
    const b = ok(await store.insert(row(type, key)));
    assert.deepEqual(await store.releaseExpired([type], at(2000), () => 8), [{ id: a, type, payload: {}, dead: false }]);
    assert.deepEqual((await store.claim([type], 5, at(2000), 60_000)).map((j) => j.id), [a]);
    assert.equal((await get(b)).status, 'waiting');
  });
});

describe('C7 retrying dead jobs', () => {
  async function dead(type: string, key: string | null, finishedAt: Date, error = 'Error: boom'): Promise<number> {
    const id = ok(await store.insert(row(type, key, at(0), { id: 'x' })));
    const [claimed] = await store.claim([type], 1, T0, 60_000);
    assert.equal(claimed!.id, id);
    assert.equal(await store.bury(claimed!, finishedAt, error), true);
    return id;
  }

  it('retryDead reports not_found and not_dead', async () => {
    const type = newType();
    assert.deepEqual(await store.retryDead(2_000_000_000, T0), { ok: false, reason: 'not_found' });
    const waiting = ok(await store.insert(row(type)));
    assert.deepEqual(await store.retryDead(waiting, T0), { ok: false, reason: 'not_dead' });
    const [c] = await store.claim([type], 1, T0, 1000);
    assert.deepEqual(await store.retryDead(waiting, T0), { ok: false, reason: 'not_dead' });
    await store.succeed(c!, T0);
    assert.deepEqual(await store.retryDead(waiting, T0), { ok: false, reason: 'not_dead' });
  });

  it('a retried job gets its full number of tries again and keeps its planned time and last error', async () => {
    const type = newType();
    const id = await dead(type, null, at(10), 'Error: last words');
    await db.update(jobs).set({ attempts: 8 }).where(eq(jobs.id, id));
    assert.deepEqual(await store.retryDead(id, at(5000)), { ok: true });
    const r = await get(id);
    assert.equal(r.status, 'waiting');
    assert.equal(r.attempts, 0);
    assert.equal(r.finishedAt, null);
    assert.equal(r.runAt.getTime(), at(5000).getTime());
    assert.equal(r.plannedAt.getTime(), T0.getTime());
    assert.equal(r.lastError, 'Error: last words');
    const [again] = await store.claim([type], 1, at(5000), 1000);
    assert.equal(again!.id, id);
    assert.equal(again!.attempt, 1);
    assert.deepEqual(await store.retryDead(id, at(6000)), { ok: false, reason: 'not_dead' }, 'it is running now');
  });

  it('is refused with key_waiting while another job with the same key is waiting', async () => {
    const type = newType();
    const key = `${type}:k`;
    const d = await dead(type, key, at(10));
    const w = ok(await store.insert(row(type, key)));
    assert.deepEqual(await store.retryDead(d, at(5000)), { ok: false, reason: 'key_waiting', uniqueKey: key, waitingId: w });
    assert.equal((await get(d)).status, 'dead');
  });

  it('is accepted while the same key runs, and then waits for it', async () => {
    const type = newType();
    const key = `${type}:k`;
    const d = await dead(type, key, at(10));
    ok(await store.insert(row(type, key)));
    const [running] = await store.claim([type], 1, at(20), 60_000);
    assert.deepEqual(await store.retryDead(d, at(30)), { ok: true });
    assert.deepEqual(await store.claim([type], 5, at(40), 60_000), []);
    await store.succeed(running!, at(50));
    assert.deepEqual((await store.claim([type], 5, at(60), 60_000)).map((j) => j.id), [d]);
  });

  it('findDead lists the newest first with the total, a limit and a type filter; findDeadIds lists the oldest first', async () => {
    const type = newType();
    const otherType = newType();
    const d1 = await dead(type, null, at(100), 'Error: one');
    const d2 = await dead(type, null, at(300), 'Error: two');
    const d3 = await dead(type, null, at(200), 'Error: three');
    await dead(otherType, null, at(400));
    const all = await store.findDead({ type, limit: 100 });
    assert.equal(all.total, 3);
    assert.deepEqual(all.rows.map((r) => r.id), [d2, d3, d1]);
    assert.deepEqual(all.rows[0], {
      id: d2, type, payload: '{"id":"x"}', attempts: 1, lastError: 'Error: two', finishedAt: at(300),
    });
    const limited = await store.findDead({ type, limit: 2 });
    assert.equal(limited.total, 3);
    assert.deepEqual(limited.rows.map((r) => r.id), [d2, d3]);
    assert.deepEqual(await store.findDeadIds(type), [d1, d3, d2]);
    assert.equal((await store.findDead({ limit: 1 })).rows.length, 1);
  });
});

describe('C8 kept rows', () => {
  it('succeeded and dead rows are still there after further polls and releases', async () => {
    const type = newType();
    const ok1 = ok(await store.insert(row(type)));
    const dead1 = ok(await store.insert(row(type)));
    const claimed = await store.claim([type], 5, T0, 1000);
    await store.succeed(claimed.find((j) => j.id === ok1)!, at(10));
    await store.bury(claimed.find((j) => j.id === dead1)!, at(10), 'Error: x');
    for (let i = 0; i < 3; i++) {
      await store.releaseExpired([type], at(1_000_000 * (i + 1)), () => 8);
      await store.claim([type], 5, at(1_000_000 * (i + 1)), 1000);
    }
    assert.equal((await get(ok1)).status, 'succeeded');
    assert.ok((await get(ok1)).finishedAt);
    assert.equal((await get(dead1)).status, 'dead');
  });

  it('countWaitingOfOtherTypes counts waiting jobs of types not given', async () => {
    const mine = newType();
    const theirs = newType();
    await store.insert(row(theirs));
    await store.insert(row(theirs));
    await store.insert(row(mine));
    const counts = await store.countWaitingOfOtherTypes([mine]);
    assert.equal(counts.find((c) => c.type === theirs)?.count, 2);
    assert.equal(counts.find((c) => c.type === mine), undefined);
  });
});
