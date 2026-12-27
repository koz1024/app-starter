import { Injectable } from '@nestjs/common';
import { JobStore } from './infrastructure/stores/JobStore';
import { JobRegistry } from './JobRegistry';
import type { EnqueueInput } from './jobTypes';

const KEY_PATTERN = /^[a-z0-9:._-]{1,255}$/;
export const SCHEDULE_KEY_PREFIX = 'schedule:';

/** Adds jobs to the queue. Handlers must be idempotent: a job can run more than once. */
@Injectable()
export class JobQueue {
  constructor(
    protected readonly registry: JobRegistry,
    protected readonly jobs: JobStore,
  ) {}

  /** The job's id, or `null` when a job with the same unique key is already waiting. */
  async enqueue(input: EnqueueInput): Promise<number | null> {
    if (!this.registry.has(input.type)) throw new Error(`Unknown job type "${input.type}"`);
    const key = input.uniqueKey;
    if (key !== undefined) {
      if (!KEY_PATTERN.test(key)) throw new Error(`Invalid unique key "${key}"`);
      if (key.startsWith(SCHEDULE_KEY_PREFIX)) throw new Error('Unique keys starting with "schedule:" are reserved');
    }
    const runAt = input.runAt ?? new Date();
    return this.jobs.insert({
      type: input.type,
      payload: JSON.stringify(input.payload),
      uniqueKey: key ?? null,
      waitingKey: key ?? null,
      plannedAt: runAt,
      runAt,
    });
  }
}
