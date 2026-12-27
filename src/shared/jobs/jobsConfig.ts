import type { ConfigService } from '@nestjs/config';

export const JOBS_CONFIG = Symbol('JOBS_CONFIG');

export interface JobsConfig {
  workerOn: boolean;
  concurrency: number;
  pollMs: number;
  leaseMs: number;
  shutdownMs: number;
}

function read(config: ConfigService, name: string): string | undefined {
  const v = config.get<string>(name);
  return v === undefined || v.trim() === '' ? undefined : v.trim();
}

function readInt(config: ConfigService, name: string, fallback: number, allowZero = false): number {
  const v = read(config, name);
  if (v === undefined) return fallback;
  const n = Number(v);
  if (!/^\d+$/.test(v) || !Number.isSafeInteger(n) || (n === 0 && !allowZero)) {
    throw new Error(`${name} must be a whole number above 0, got "${v}"`);
  }
  return n;
}

/** A blank value counts as unset. A bad value throws, which stops the app at startup. */
export function readJobsConfig(config: ConfigService): JobsConfig {
  const worker = read(config, 'JOBS_WORKER') ?? 'on';
  if (worker !== 'on' && worker !== 'off') {
    throw new Error(`JOBS_WORKER must be "on" or "off", got "${worker}"`);
  }
  return {
    workerOn: worker === 'on',
    concurrency: readInt(config, 'JOBS_CONCURRENCY', 5),
    pollMs: readInt(config, 'JOBS_POLL_MS', 1000),
    leaseMs: readInt(config, 'JOBS_LEASE_MS', 60000),
    shutdownMs: readInt(config, 'JOBS_SHUTDOWN_MS', 25000, true),
  };
}
