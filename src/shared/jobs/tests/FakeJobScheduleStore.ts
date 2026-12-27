import { JobScheduleStore } from '../infrastructure/stores/JobScheduleStore';
import type { ScheduleInput } from '../jobTypes';

/** In-memory JobScheduleStore for unit tests. */
export class FakeJobScheduleStore extends JobScheduleStore {
  saved = new Map<string, { input: ScheduleInput; now: Date }>();
  removed: string[] = [];
  enqueueDueCalls = 0;

  constructor() {
    super(null as never);
  }

  async save(input: ScheduleInput, now: Date): Promise<void> {
    this.saved.set(input.key, { input, now });
  }

  async remove(key: string): Promise<boolean> {
    this.removed.push(key);
    return this.saved.delete(key);
  }

  async enqueueDue(): Promise<number> {
    this.enqueueDueCalls++;
    return 0;
  }
}
