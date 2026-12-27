/**
 * Real-process checks for `JobWorker`: several worker processes on one database,
 * a killed worker (`SIGKILL`) and its takeover, a long job whose worker lives on, and `SIGTERM` with a short and with
 * a too-long job. Not a unit test (`.integration.ts`). Needs DATABASE_URL pointing at a throwaway database:
 *   DATABASE_URL=… node --import tsx --test "src/**\/tests/integration/**\/*.integration.ts"
 *
 * The same file is the child: spawned with `WORKER_CHILD_TYPE` set, it builds the worker by hand (dependency
 * injection does not work under `tsx`), registers one handler and acts like Nest's shutdown hooks on `SIGTERM`.
 * Short `JOBS_*` values keep it quick; the tests wait for rows to change, never for a fixed time.
 * Job types are named `test.…`, so a running app (which knows none of them) never touches these rows.
 */
import 'reflect-metadata';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createPool, type Pool } from 'mysql2/promise';
import { drizzle } from 'drizzle-orm/mysql2';
import { eq, like } from 'drizzle-orm';
import { JobScheduleStore } from '../../infrastructure/stores/JobScheduleStore';
import { JobStore } from '../../infrastructure/stores/JobStore';
import { jobs } from '../../infrastructure/schemas/jobs';
import { JobRegistry } from '../../JobRegistry';
import { JobWorker } from '../../JobWorker';
import { readJobsConfig } from '../../jobsConfig';
import { PermanentJobError } from '../../jobTypes';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
if (url.includes(':3306')) throw new Error('Refusing to run against port 3306');

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------------------------------- child mode
if (process.env.WORKER_CHILD_TYPE) {
  const type = process.env.WORKER_CHILD_TYPE;
  const env = process.env;
  const pool = createPool(url);
  const db = drizzle(pool);
  const registry = new JobRegistry();
  // payload.sleepMs applies to the first try only when payload.firstOnly is set; a later try finishes at once
  registry.register(
    type,
    async (job) => {
      console.log(`RAN ${job.id} attempt ${job.attempt} pid ${process.pid}`);
      const sleepMs = Number((job.payload as { sleepMs?: number }).sleepMs ?? 0);
      const firstOnly = Boolean((job.payload as { firstOnly?: boolean }).firstOnly);
      if (sleepMs > 0 && (!firstOnly || job.attempt === 1)) await sleep(sleepMs);
      const fail = (job.payload as { fail?: string }).fail;
      if (fail === 'error') throw new Error('upstream said no');
      if (fail === 'permanent') throw new PermanentJobError('cannot ever work');
      if (fail === 'long') throw new Error('x'.repeat(5000));
      console.log(`DONE ${job.id}`);
    },
    env.WORKER_CHILD_MAX_ATTEMPTS ? { maxAttempts: Number(env.WORKER_CHILD_MAX_ATTEMPTS) } : undefined,
  );
  const config = readJobsConfig({ get: (name: string) => env[name] } as never);
  const worker = new JobWorker(registry, new JobStore(db), new JobScheduleStore(db), config);
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    await worker.beforeApplicationShutdown();
    await pool.end().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGTERM', () => void stop());
  worker.onApplicationBootstrap();
  console.log('CHILD READY');
  // keep the process alive; a real app has its HTTP server
  setInterval(() => undefined, 1 << 30);
} else {
  defineTests();
}

// ---------------------------------------------------------------------------------------------------- parent mode
function defineTests(): void {
  const RUN = randomUUID().slice(0, 8);
  const PREFIX = `test.proc.${RUN}.`;
  let seq = 0;
  const newType = () => `${PREFIX}${++seq}`;
  let pool: Pool;
  let store: JobStore;
  const db = () => drizzle(pool);
  const children: Child[] = [];

  class Child {
    readonly proc: ChildProcess;
    output = '';
    exitCode: number | null | undefined;
    readonly exited: Promise<void>;
    constructor(type: string, extra: Record<string, string>) {
      this.proc = spawn(process.execPath, ['--import', 'tsx', new URL(import.meta.url).pathname], {
        env: {
          ...process.env,
          WORKER_CHILD_TYPE: type,
          JOBS_POLL_MS: '100',
          JOBS_LEASE_MS: '1500',
          JOBS_SHUTDOWN_MS: '5000',
          JOBS_CONCURRENCY: '3',
          ...extra,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      this.proc.stdout!.on('data', (d) => (this.output += d));
      this.proc.stderr!.on('data', (d) => (this.output += d));
      this.exited = new Promise((resolve) =>
        this.proc.on('exit', (code) => {
          this.exitCode = code;
          resolve();
        }),
      );
      children.push(this);
    }
    ready = () => waitFor(() => this.output.includes('CHILD READY'), 30_000, 'child ready');
    ran = () => [...this.output.matchAll(/^RAN (\d+) attempt (\d+)/gm)].map((m) => ({ id: Number(m[1]), attempt: Number(m[2]) }));
  }

  async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs = 20_000, what = 'condition'): Promise<void> {
    const start = Date.now();
    while (!(await check())) {
      if (Date.now() - start > timeoutMs) throw new Error(`Timed out waiting for ${what}`);
      await sleep(50);
    }
  }
  const rowOf = async (id: number) => (await db().select().from(jobs).where(eq(jobs.id, id)))[0]!;
  const enqueue = async (type: string, payload: object, key: string | null = null) => {
    const now = new Date();
    const id = await store.insert({ type, payload: JSON.stringify(payload), uniqueKey: key, waitingKey: key, plannedAt: now, runAt: now });
    assert.notEqual(id, null);
    return id as number;
  };

  before(() => {
    pool = createPool(url!);
    store = new JobStore(drizzle(pool));
  });

  after(async () => {
    for (const c of children) if (c.exitCode === undefined) c.proc.kill('SIGKILL');
    await Promise.all(children.map((c) => c.exited));
    await db().delete(jobs).where(like(jobs.type, `${PREFIX}%`));
    await pool.end();
  });

  describe('C2 several processes, one claimer', () => {
    it('two worker processes run 60 jobs between them, each job once', async () => {
      const type = newType();
      const a = new Child(type, {});
      const b = new Child(type, {});
      await Promise.all([a.ready(), b.ready()]);
      const ids: number[] = [];
      for (let i = 0; i < 60; i++) ids.push(await enqueue(type, { sleepMs: 100 }));
      await waitFor(async () => {
        const rows = await db().select().from(jobs).where(eq(jobs.type, type));
        return rows.every((r) => r.status === 'succeeded');
      }, 30_000, 'all jobs succeeded');
      const all = [...a.ran(), ...b.ran()];
      assert.equal(all.length, 60, 'every job ran exactly once in total');
      assert.deepEqual(all.map((r) => r.id).sort((x, y) => x - y), [...ids].sort((x, y) => x - y));
      assert.ok(a.ran().length > 0 && b.ran().length > 0, `both processes took part (${a.ran().length}/${b.ran().length})`);
      for (const id of ids) assert.equal((await rowOf(id)).attempts, 1);
    });

    it('a process with the worker off logs it, runs nothing (also when another process enqueues) and can enqueue', async () => {
      const type = newType();
      const off = new Child(type, { JOBS_WORKER: 'off' });
      await off.ready();
      assert.match(off.output, /Job worker is off \(JOBS_WORKER=off\)/);
      assert.doesNotMatch(off.output, /Job worker is on/);
      const id = await enqueue(type, {}); // enqueuing needs no worker
      await sleep(1500);
      const row = await rowOf(id);
      assert.equal(row.status, 'waiting');
      assert.equal(row.attempts, 0);
      assert.equal(off.ran().length, 0);
      // an "on" worker for the same type then takes it
      const on = new Child(type, {});
      await on.ready();
      assert.match(on.output, /Job worker is on \(3 at a time, polling every 100 ms\)/);
      await waitFor(async () => (await rowOf(id)).status === 'succeeded', 20_000, 'job run by the on worker');
      assert.equal(off.ran().length, 0);
      off.proc.kill('SIGTERM');
      on.proc.kill('SIGTERM');
      await Promise.all([off.exited, on.exited]);
      assert.doesNotMatch(off.output, /Job worker stopped with/);
    });
  });

  describe('C3 failures', () => {
    it('a failing job waits for a retry about 30 s later and keeps its error without a stack; a permanent failure is dead at once; a long error is cut', async () => {
      const type = newType();
      const child = new Child(type, {});
      await child.ready();
      const failing = await enqueue(type, { fail: 'error' });
      const permanent = await enqueue(type, { fail: 'permanent' });
      const long = await enqueue(type, { fail: 'long' });
      await waitFor(async () => {
        const rows = await Promise.all([failing, permanent, long].map(rowOf));
        return rows.every((r) => r.attempts === 1 && r.status !== 'running');
      }, 20_000, 'jobs failed once');
      const started = Date.now();
      const f = await rowOf(failing);
      assert.equal(f.status, 'waiting');
      assert.equal(f.attempts, 1);
      assert.equal(f.lastError, 'Error: upstream said no');
      const delay = f.runAt.getTime() - started;
      assert.ok(delay > 20_000 && delay < 40_000, `first retry about 30 s away, was ${delay} ms`);
      const p = await rowOf(permanent);
      assert.equal(p.status, 'dead');
      assert.equal(p.attempts, 1);
      assert.equal(p.lastError, 'PermanentJobError: cannot ever work');
      assert.ok(p.finishedAt);
      const l = await rowOf(long);
      assert.equal(l.status, 'waiting');
      assert.equal(l.lastError!.length, 1000);
      assert.match(child.output, /Job \d+ \(.+\) failed, try 1 of 8: Error: upstream said no/);
      assert.match(child.output, /is dead after 1 tries: PermanentJobError: cannot ever work/);
      child.proc.kill('SIGTERM');
      await child.exited;
    });

    it('a type with its own limit is dead after that many tries', async () => {
      const type = newType();
      const child = new Child(type, { WORKER_CHILD_MAX_ATTEMPTS: '2' });
      await child.ready();
      const id = await enqueue(type, { fail: 'error' });
      await waitFor(async () => (await rowOf(id)).attempts === 1 && (await rowOf(id)).status === 'waiting', 20_000, 'first failure');
      // skip the 30 s wait: the retry is due now
      await db().update(jobs).set({ runAt: new Date() }).where(eq(jobs.id, id));
      await waitFor(async () => (await rowOf(id)).status === 'dead', 20_000, 'dead after the limit');
      const row = await rowOf(id);
      assert.equal(row.attempts, 2);
      assert.equal(row.lastError, 'Error: upstream said no');
      assert.match(child.output, /is dead after 2 tries/);
      child.proc.kill('SIGTERM');
      await child.exited;
    });
  });

  describe('C4 a worker that died', () => {
    it('a job whose worker was killed is picked up again after the lease, and the cut-off try counts', async () => {
      const type = newType();
      const a = new Child(type, {});
      await a.ready();
      const id = await enqueue(type, { sleepMs: 60_000, firstOnly: true });
      await waitFor(async () => (await rowOf(id)).status === 'running', 20_000, 'job running in the first worker');
      assert.equal((await rowOf(id)).attempts, 1);
      a.proc.kill('SIGKILL');
      await a.exited;
      const b = new Child(type, {});
      await b.ready();
      await waitFor(async () => (await rowOf(id)).status === 'succeeded', 30_000, 'takeover by the second worker');
      const row = await rowOf(id);
      assert.equal(row.attempts, 2, 'the cut-off try counted');
      assert.deepEqual(b.ran(), [{ id, attempt: 2 }]);
      b.proc.kill('SIGTERM');
      await b.exited;
    });

    it('when the cut-off try was the last one the job is dead with the worker-stopped error', async () => {
      const type = newType();
      const a = new Child(type, { WORKER_CHILD_MAX_ATTEMPTS: '1' });
      await a.ready();
      const id = await enqueue(type, { sleepMs: 60_000 });
      await waitFor(async () => (await rowOf(id)).status === 'running', 20_000, 'job running');
      a.proc.kill('SIGKILL');
      await a.exited;
      const b = new Child(type, { WORKER_CHILD_MAX_ATTEMPTS: '1' });
      await b.ready();
      await waitFor(async () => (await rowOf(id)).status === 'dead', 30_000, 'job dead');
      const row = await rowOf(id);
      assert.equal(row.lastError, 'The worker stopped before the job finished');
      assert.equal(row.attempts, 1);
      assert.deepEqual(b.ran(), [], 'it was not run again');
      b.proc.kill('SIGTERM');
      await b.exited;
    });

    it('a long job is not taken over while its worker is alive, however short the lease', async () => {
      const type = newType();
      const a = new Child(type, { JOBS_LEASE_MS: '900', JOBS_CONCURRENCY: '1' });
      const b = new Child(type, { JOBS_LEASE_MS: '900' });
      await Promise.all([a.ready(), b.ready()]);
      const id = await enqueue(type, { sleepMs: 4500 }); // five leases long
      await waitFor(async () => (await rowOf(id)).status === 'succeeded', 30_000, 'long job succeeded');
      const row = await rowOf(id);
      assert.equal(row.attempts, 1);
      assert.equal(a.ran().length + b.ran().length, 1, 'it ran once');
      assert.doesNotMatch(a.output + b.output, /lost its claim|queued again|is dead/);
      a.proc.kill('SIGTERM');
      b.proc.kill('SIGTERM');
      await Promise.all([a.exited, b.exited]);
    });
  });

  describe('C6 shutdown', () => {
    it('SIGTERM: stops claiming, waits for the running job, then logs "Job worker stopped"', async () => {
      const type = newType();
      const child = new Child(type, { JOBS_CONCURRENCY: '1' });
      await child.ready();
      const running = await enqueue(type, { sleepMs: 1500 });
      await waitFor(async () => (await rowOf(running)).status === 'running', 20_000, 'first job running');
      const behind = await enqueue(type, {}); // waiting: the only slot is taken
      child.proc.kill('SIGTERM');
      await child.exited;
      assert.equal(child.exitCode, 0);
      assert.match(child.output, /Job worker stopped\b(?! with)/);
      assert.equal((await rowOf(running)).status, 'succeeded', 'the running job was waited for');
      const left = await rowOf(behind);
      assert.equal(left.status, 'waiting', 'no new claim after shutdown started');
      assert.equal(left.attempts, 0);
    });

    it('SIGTERM with a job that is too long: gives up at the limit, leaves the claim, and a new worker takes it', async () => {
      const type = newType();
      const child = new Child(type, { JOBS_SHUTDOWN_MS: '1000', JOBS_LEASE_MS: '2000' });
      await child.ready();
      const id = await enqueue(type, { sleepMs: 60_000, firstOnly: true });
      await waitFor(async () => (await rowOf(id)).status === 'running', 20_000, 'job running');
      const signalledAt = Date.now();
      child.proc.kill('SIGTERM');
      await child.exited;
      const took = Date.now() - signalledAt;
      assert.ok(took >= 900 && took < 8000, `waited about the limit, took ${took} ms`);
      assert.match(child.output, /Job worker stopped with 1 jobs still running/);
      const row = await rowOf(id);
      assert.equal(row.status, 'running', 'the job is not released at once');
      assert.equal(row.attempts, 1);
      const next = new Child(type, { JOBS_LEASE_MS: '2000' });
      await next.ready();
      await waitFor(async () => (await rowOf(id)).status === 'succeeded', 30_000, 'takeover after the claim ran out');
      assert.equal((await rowOf(id)).attempts, 2);
      next.proc.kill('SIGTERM');
      await next.exited;
    });
  });
}
