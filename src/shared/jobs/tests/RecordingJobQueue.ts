import { JobQueue } from '../JobQueue';
import type { EnqueueInput } from '../jobTypes';
import { JobRegistry } from '../JobRegistry';

/** A JobQueue for other features' tests that remembers what was enqueued. Skips the registered-type check. */
export class RecordingJobQueue extends JobQueue {
  readonly enqueued: EnqueueInput[] = [];
  private readonly keys = new Set<string>();
  private nextId = 1;

  constructor() {
    super(new JobRegistry(), null as never);
  }

  async enqueue(input: EnqueueInput): Promise<number | null> {
    if (input.uniqueKey !== undefined) {
      if (this.keys.has(input.uniqueKey)) return null;
      this.keys.add(input.uniqueKey);
    }
    this.enqueued.push(input);
    return this.nextId++;
  }

  ofType(type: string): EnqueueInput[] {
    return this.enqueued.filter((e) => e.type === type);
  }

  clear(): void {
    this.enqueued.length = 0;
    this.keys.clear();
  }
}
