import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ClaimedJob } from '../infrastructure/stores/JobStore';
import { JobRegistry } from '../JobRegistry';
import { JobWorker } from '../JobWorker';
import type { JobsConfig } from '../jobsConfig';
import { PermanentJobError, type DeadJobNotice, type JobHandler, type JobTypeOptions } from '../jobTypes';
import { retryDelayMs } from '../retryDelay';
import { FakeJobScheduleStore } from './FakeJobScheduleStore';
import { FakeJobStore } from './FakeJobStore';

const CONFIG: JobsConfig = { workerOn: true, concurrency: 2, pollMs: 10, leaseMs: 60000, shutdownMs: 200 };

let nextId = 1;
function job(overrides: Partial<ClaimedJob> = {}): ClaimedJob {
  const id = nextId++;
  return {
    id, type: 't', payload: {}, attempt: 1, plannedAt: new Date('2030-01-01T00:00:00Z'),
    uniqueKey: null, claimToken: `token-${id}`, ...overrides,
  };
}

function setup(handler: JobHandler, options: JobTypeOptions = {}, config: Partial<JobsConfig> = {}) {
  const registry = new JobRegistry();
  registry.register('t', handler, options);
  const store = new FakeJobStore();
  const schedules = new FakeJobScheduleStore();
  const worker = new JobWorker(registry, store, schedules, { ...CONFIG, ...config });
  return { registry, store, schedules, worker };
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

describe('JobWorker', () => {
  it('with the worker off, bootstrap claims nothing and polls nothing', async () => {
    const { store, worker } = setup(async () => {}, {}, { workerOn: false });
    worker.onApplicationBootstrap();
    await sleep(40);
    assert.equal(store.claimCalls.length, 0);
    await worker.beforeApplicationShutdown();
  });

  it('a pass releases expired claims, enqueues due schedules, then claims for the free slots only', async () => {
    const { store, schedules, worker } = setup(async () => {});
    store.toClaim = [job(), job(), job()];
    await worker.poll();
    await worker.idle();
    assert.equal(schedules.enqueueDueCalls, 1);
    assert.deepEqual(store.claimCalls.map((c) => [c.types, c.limit, c.leaseMs]), [[['t'], 2, 60000]]);
    assert.equal(store.succeeded.length, 2);
  });

  it('success marks the job succeeded and the handler gets plannedAt, attempt and payload', async () => {
    let seen: unknown;
    const { store, worker } = setup(async (j) => { seen = j; });
    const planned = new Date('2029-05-05T10:00:00Z');
    store.toClaim = [job({ id: 99, payload: { userId: 4 }, plannedAt: planned, attempt: 3 })];
    await worker.poll();
    await worker.idle();
    assert.deepEqual(seen, { id: 99, type: 't', payload: { userId: 4 }, attempt: 3, plannedAt: planned });
    assert.equal(store.succeeded[0].id, 99);
  });

  it('a failure before the limit is retried after the delay for that try, with "<name>: <message>"', async () => {
    const { store, worker } = setup(async () => { throw new TypeError('boom'); });
    store.toClaim = [job({ attempt: 2 })];
    const before = Date.now();
    await worker.poll();
    await worker.idle();
    assert.equal(store.buried.length, 0);
    assert.equal(store.retried[0].error, 'TypeError: boom');
    const delay = store.retried[0].runAt.getTime() - before;
    assert.ok(Math.abs(delay - retryDelayMs(2)) < 1000, `delay ${delay}`);
  });

  it('the stored error is cut to 1000 characters', async () => {
    const { store, worker } = setup(async () => { throw new Error('x'.repeat(5000)); });
    store.toClaim = [job()];
    await worker.poll();
    await worker.idle();
    assert.equal(store.retried[0].error.length, 1000);
  });

  it('the 8th failed try (default limit) makes the job dead with its last error', async () => {
    const { store, worker } = setup(async () => { throw new Error('still failing'); });
    store.toClaim = [job({ attempt: 8 })];
    await worker.poll();
    await worker.idle();
    assert.equal(store.retried.length, 0);
    assert.equal(store.buried[0].error, 'Error: still failing');
  });

  it('a type with its own limit is buried at that limit, not before', async () => {
    const { store, worker } = setup(async () => { throw new Error('x'); }, { maxAttempts: 2 }, { concurrency: 5 });
    store.toClaim = [job({ attempt: 1 }), job({ attempt: 2 })];
    await worker.poll();
    await worker.idle();
    assert.equal(store.retried.length, 1);
    assert.equal(store.buried.length, 1);
  });

  it('a PermanentJobError makes the job dead at once', async () => {
    const { store, worker } = setup(async () => { throw new PermanentJobError('user is gone'); });
    store.toClaim = [job({ attempt: 1 })];
    await worker.poll();
    await worker.idle();
    assert.equal(store.retried.length, 0);
    assert.equal(store.buried[0].error, 'PermanentJobError: user is gone');
  });

  it('a lost claim does not break anything', async () => {
    const { store, worker } = setup(async () => {});
    store.claimLost = true;
    store.toClaim = [job()];
    await worker.poll();
    await worker.idle();
    assert.equal(store.succeeded.length, 1);
  });

  it('renews the claims of running jobs while they run', async () => {
    const { store, worker } = setup(() => sleep(80), {}, { leaseMs: 30 });
    const j = job();
    store.toClaim = [j];
    await worker.poll();
    await worker.idle();
    assert.ok(store.renewed.length >= 1);
    assert.deepEqual(store.renewed[0], [j.claimToken]);
  });

  it('a failing pass is logged and the next pass still runs', async () => {
    const { store, worker } = setup(async () => {});
    store.failClaim = new Error('db down');
    await worker.poll(); // does not throw
    store.failClaim = null;
    store.toClaim = [job()];
    await worker.poll();
    await worker.idle();
    assert.equal(store.succeeded.length, 1);
  });

  it('polling goes on by itself after bootstrap', async () => {
    const { store, worker } = setup(async () => {});
    worker.onApplicationBootstrap();
    await sleep(60);
    assert.ok(store.claimCalls.length >= 2);
    await worker.beforeApplicationShutdown();
  });

  it('shutdown stops claiming and waits for a running job', async () => {
    let finished = false;
    const { store, worker } = setup(async () => { await sleep(50); finished = true; });
    store.toClaim = [job()];
    await worker.poll();
    const claims = store.claimCalls.length;
    await worker.beforeApplicationShutdown();
    assert.equal(finished, true);
    assert.equal(store.succeeded.length, 1);
    store.toClaim = [job()];
    await worker.poll();
    assert.equal(store.claimCalls.length, claims, 'no claim after shutdown began');
  });

  it('shutdown gives up at the limit and leaves the job running', async () => {
    const { store, worker } = setup(() => sleep(500), {}, { shutdownMs: 30 });
    store.toClaim = [job()];
    await worker.poll();
    const started = Date.now();
    await worker.beforeApplicationShutdown();
    assert.ok(Date.now() - started < 300);
    assert.equal(store.succeeded.length, 0);
    assert.equal(store.retried.length + store.buried.length, 0, 'the job is not released by the worker');
  });
});

describe('JobWorker onDead', () => {
  const failing = async () => { throw new Error('still failing'); };

  function hooked(handler: JobHandler) {
    const seen: DeadJobNotice[] = [];
    const ctx = setup(handler, { maxAttempts: 2, onDead: async (j) => { seen.push(j); } });
    return { ...ctx, seen };
  }

  it('the hook gets the id and payload on the last try, before the job is buried', async () => {
    const order: string[] = [];
    const seen: DeadJobNotice[] = [];
    const { store, worker } = setup(failing, {
      maxAttempts: 2,
      onDead: async (j) => { seen.push(j); order.push(`hook, buried ${store.buried.length}`); },
    });
    store.toClaim = [job({ id: 41, payload: { exportId: 5 }, attempt: 2 })];
    await worker.poll();
    await worker.idle();
    assert.deepEqual(seen, [{ id: 41, payload: { exportId: 5 } }]);
    assert.deepEqual(order, ['hook, buried 0']);
    assert.equal(store.buried.length, 1);
  });

  it('the hook is not called for a success or for a failure with tries left', async () => {
    const ok = hooked(async () => {});
    ok.store.toClaim = [job({ attempt: 2 })];
    await ok.worker.poll();
    await ok.worker.idle();
    const retried = hooked(failing);
    retried.store.toClaim = [job({ attempt: 1 })];
    await retried.worker.poll();
    await retried.worker.idle();
    assert.equal(retried.store.retried.length, 1);
    assert.deepEqual([...ok.seen, ...retried.seen], []);
  });

  it('the hook is called on a PermanentJobError at the first try', async () => {
    const { store, worker, seen } = hooked(async () => { throw new PermanentJobError('gone'); });
    store.toClaim = [job({ id: 42, payload: { connectionId: 3 }, attempt: 1 })];
    await worker.poll();
    await worker.idle();
    assert.deepEqual(seen, [{ id: 42, payload: { connectionId: 3 } }]);
    assert.equal(store.buried.length, 1);
  });

  it('the hook is called for an expired lease that left the job dead, not for one queued again', async () => {
    const { store, worker, seen } = hooked(async () => {});
    store.expired = [
      { id: 7, type: 't', payload: { exportId: 1 }, dead: true },
      { id: 8, type: 't', payload: { exportId: 2 }, dead: false },
    ];
    await worker.poll();
    await worker.idle();
    assert.deepEqual(seen, [{ id: 7, payload: { exportId: 1 } }]);
  });

  it('a failing hook is swallowed: the job is still buried and the worker goes on', async () => {
    const { store, worker } = setup(failing, {
      maxAttempts: 1,
      onDead: async () => { throw new Error('hook broke'); },
    });
    store.expired = [{ id: 9, type: 't', payload: {}, dead: true }];
    store.toClaim = [job()];
    await worker.poll();
    await worker.idle();
    assert.equal(store.buried.length, 1);
    assert.equal(store.claimCalls.length, 1, 'the pass went on after the hook of the expired job failed');
  });
});
