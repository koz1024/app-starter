import { Injectable } from '@nestjs/common';
import { JobScheduleStore } from './infrastructure/stores/JobScheduleStore';
import { JobRegistry } from './JobRegistry';
import type { ScheduleInput } from './jobTypes';
import { assertRecurrence } from './recurrence';

const KEY_PATTERN = /^[a-z0-9:._-]{1,200}$/;

/** Sets and removes recurring schedules. Call `set` again at any time: an unchanged recurrence keeps its next run. */
@Injectable()
export class JobScheduler {
  constructor(
    protected readonly registry: JobRegistry,
    protected readonly scheduleStore: JobScheduleStore,
  ) {}

  async set(input: ScheduleInput): Promise<void> {
    if (!this.registry.has(input.type)) throw new Error(`Unknown job type "${input.type}"`);
    if (!KEY_PATTERN.test(input.key)) throw new Error(`Invalid schedule key "${input.key}"`);
    assertRecurrence(input.recurrence);
    await this.scheduleStore.save(input, new Date());
  }

  remove(key: string): Promise<boolean> {
    return this.scheduleStore.remove(key);
  }
}
