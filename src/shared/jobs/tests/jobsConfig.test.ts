import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ConfigService } from '@nestjs/config';
import { readJobsConfig } from '../jobsConfig';

function cfg(values: Record<string, string>): ConfigService {
  return { get: (k: string) => values[k] } as unknown as ConfigService;
}

describe('readJobsConfig', () => {
  it('defaults: worker on, 5 at a time, 1 s poll, 60 s lease, 25 s shutdown', () => {
    assert.deepEqual(readJobsConfig(cfg({})), {
      workerOn: true, concurrency: 5, pollMs: 1000, leaseMs: 60000, shutdownMs: 25000,
    });
  });

  it('JOBS_WORKER=off turns the worker off', () => {
    assert.equal(readJobsConfig(cfg({ JOBS_WORKER: 'off' })).workerOn, false);
  });

  it('a blank value counts as unset', () => {
    const c = readJobsConfig(cfg({ JOBS_WORKER: '  ', JOBS_CONCURRENCY: '', JOBS_SHUTDOWN_MS: ' ' }));
    assert.equal(c.workerOn, true);
    assert.equal(c.concurrency, 5);
    assert.equal(c.shutdownMs, 25000);
  });

  it('reads numeric overrides', () => {
    const c = readJobsConfig(cfg({ JOBS_CONCURRENCY: '2', JOBS_POLL_MS: '50', JOBS_LEASE_MS: '300', JOBS_SHUTDOWN_MS: '900' }));
    assert.deepEqual([c.concurrency, c.pollMs, c.leaseMs, c.shutdownMs], [2, 50, 300, 900]);
  });

  it('rejects a bad JOBS_WORKER', () => {
    assert.throws(() => readJobsConfig(cfg({ JOBS_WORKER: 'yes' })), /JOBS_WORKER must be "on" or "off", got "yes"/);
  });

  it('rejects zero, negative, fractional and text numbers', () => {
    for (const v of ['0', '-1', '1.5', 'abc']) {
      assert.throws(() => readJobsConfig(cfg({ JOBS_POLL_MS: v })), new RegExp(`JOBS_POLL_MS must be a whole number above 0, got "${v}"`));
    }
  });

  it('JOBS_SHUTDOWN_MS also accepts 0', () => {
    assert.equal(readJobsConfig(cfg({ JOBS_SHUTDOWN_MS: '0' })).shutdownMs, 0);
    assert.throws(() => readJobsConfig(cfg({ JOBS_SHUTDOWN_MS: '-5' })), /JOBS_SHUTDOWN_MS must be a whole number above 0/);
  });
});
