import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { runDeadJobsCli } from '../deadJobsCli';
import type { DeadJob, RetryResult } from '../infrastructure/stores/JobStore';

function job(id: number, type = 'a.b'): DeadJob {
  return { id, type, payload: '{"x":1}', attempts: 8, lastError: 'Error: boom', finishedAt: new Date('2027-01-02T03:04:05.678Z') };
}

function setup(dead: DeadJob[], results: Record<number, RetryResult> = {}) {
  const lines: string[] = [];
  const calls = { find: [] as { type?: string; limit: number }[], retried: [] as number[] };
  const store = {
    async findDead(filter: { type?: string; limit: number }) {
      calls.find.push(filter);
      const all = dead.filter((d) => !filter.type || d.type === filter.type);
      return { rows: all.slice(0, filter.limit), total: all.length };
    },
    async findDeadIds(type: string) {
      return dead.filter((d) => d.type === type).map((d) => d.id);
    },
    async retryDead(id: number): Promise<RetryResult> {
      calls.retried.push(id);
      return results[id] ?? { ok: true };
    },
  };
  const run = (...args: string[]) => runDeadJobsCli(args, store, (l) => lines.push(l));
  return { run, lines, calls };
}

describe('jobs script: dead', () => {
  it('lists dead jobs with type, payload, attempts and error, and the count', async () => {
    const t = setup([job(7)]);
    assert.equal(await t.run('dead'), 0);
    assert.deepEqual(t.lines, [
      '#7  a.b  tries 8  died 2027-01-02 03:04:05 UTC',
      '  payload {"x":1}',
      '  error   Error: boom',
      '1 dead jobs.',
    ]);
    assert.equal(t.calls.find[0].limit, 100);
  });

  it('says so when there are none', async () => {
    const t = setup([]);
    assert.equal(await t.run('dead'), 0);
    assert.deepEqual(t.lines, ['No dead jobs.']);
  });

  it('shows the newest of a longer list and the total, honouring --limit and --type', async () => {
    const t = setup([job(1), job(2), job(3, 'other')]);
    assert.equal(await t.run('dead', '--limit', '1'), 0);
    assert.equal(t.lines.at(-1), 'Showing 1 of 3 dead jobs.');
    const u = setup([job(1), job(2), job(3, 'other')]);
    await u.run('dead', '--type', 'other');
    assert.equal(u.lines.at(-1), '1 dead jobs.');
  });

  it('rejects a bad limit and unknown flags with the usage text and exit code 2', async () => {
    for (const args of [['dead', '--limit', '0'], ['dead', '--limit', 'x'], ['dead', '--bogus', '1'], ['dead', '--type']]) {
      const t = setup([]);
      assert.equal(await t.run(...args), 2);
      assert.match(t.lines[0], /^Usage:/);
    }
  });
});

describe('jobs script: retry', () => {
  it('retries one job by id', async () => {
    const t = setup([job(5)]);
    assert.equal(await t.run('retry', '5'), 0);
    assert.deepEqual(t.lines, ['Job 5 will run again.']);
    assert.deepEqual(t.calls.retried, [5]);
  });

  it('reports not found, not dead and a waiting key with exit code 1', async () => {
    const a = setup([], { 1: { ok: false, reason: 'not_found' } });
    assert.equal(await a.run('retry', '1'), 1);
    assert.deepEqual(a.lines, ['Job 1 was not found.']);
    const b = setup([], { 2: { ok: false, reason: 'not_dead' } });
    assert.equal(await b.run('retry', '2'), 1);
    assert.deepEqual(b.lines, ['Job 2 is not dead.']);
    const c = setup([], { 3: { ok: false, reason: 'key_waiting', uniqueKey: 'k1', waitingId: 9 } });
    assert.equal(await c.run('retry', '3'), 1);
    assert.deepEqual(c.lines, ['Job 3 was not retried: job 9 with the same unique key "k1" is already waiting.']);
  });

  it('retries all of one type, listing the skipped ones', async () => {
    const t = setup([job(1), job(2), job(3, 'other')], { 2: { ok: false, reason: 'key_waiting', uniqueKey: 'k', waitingId: 8 } });
    assert.equal(await t.run('retry', '--type', 'a.b'), 0);
    assert.deepEqual(t.calls.retried, [1, 2]);
    assert.deepEqual(t.lines, [
      'Job 2 was not retried: job 8 with the same unique key "k" is already waiting.',
      'Retried 1 of 2 dead "a.b" jobs.',
    ]);
  });

  it('says so when no dead job of the type exists', async () => {
    const t = setup([]);
    assert.equal(await t.run('retry', '--type', 'x'), 0);
    assert.deepEqual(t.lines, ['No dead jobs of type "x".']);
  });
});

describe('jobs script: usage', () => {
  it('prints usage and exits 2 for anything else', async () => {
    for (const args of [[], ['frob'], ['retry'], ['retry', 'abc'], ['retry', '1', '2']]) {
      const t = setup([]);
      assert.equal(await t.run(...args), 2);
      assert.match(t.lines[0], /^Usage:/);
    }
  });
});
