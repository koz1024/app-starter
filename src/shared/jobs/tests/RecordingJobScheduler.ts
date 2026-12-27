import { JobRegistry } from '../JobRegistry';
import { JobScheduler } from '../JobScheduler';
import type { ScheduleInput } from '../jobTypes';

/** A JobScheduler for other features' tests that remembers the schedules set. Skips the registered-type check. */
export class RecordingJobScheduler extends JobScheduler {
  readonly schedules = new Map<string, ScheduleInput>();

  constructor() {
    super(new JobRegistry(), null as never);
  }

  async set(input: ScheduleInput): Promise<void> {
    this.schedules.set(input.key, input);
  }

  async remove(key: string): Promise<boolean> {
    return this.schedules.delete(key);
  }
}
