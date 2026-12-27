import { Injectable } from '@nestjs/common';
import type { JobHandler, JobPayload, JobTypeOptions } from './jobTypes';
import { DEFAULT_MAX_ATTEMPTS } from './retryDelay';

const TYPE_PATTERN = /^[a-z0-9._-]{1,100}$/;

interface Entry {
  handler: JobHandler<any>;
  maxAttempts: number;
  onDead: JobTypeOptions['onDead'];
}

/** The job types of this build and their handlers. Modules register in `onModuleInit`. */
@Injectable()
export class JobRegistry {
  private readonly entries = new Map<string, Entry>();

  register<P extends JobPayload>(type: string, handler: JobHandler<P>, options: JobTypeOptions = {}): void {
    if (!TYPE_PATTERN.test(type)) throw new Error(`Invalid job type "${type}"`);
    if (this.entries.has(type)) throw new Error(`Job type "${type}" is already registered`);
    const max = options.maxAttempts;
    if (max !== undefined && (!Number.isSafeInteger(max) || max < 1)) {
      throw new Error('maxAttempts must be a whole number above 0');
    }
    this.entries.set(type, { handler, maxAttempts: max ?? DEFAULT_MAX_ATTEMPTS, onDead: options.onDead });
  }

  has(type: string): boolean {
    return this.entries.has(type);
  }

  types(): string[] {
    return [...this.entries.keys()];
  }

  handlerOf(type: string): JobHandler {
    const entry = this.entries.get(type);
    if (!entry) throw new Error(`Unknown job type "${type}"`);
    return entry.handler;
  }

  maxAttemptsOf(type: string): number {
    return this.entries.get(type)?.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  }

  onDeadOf(type: string): JobTypeOptions['onDead'] {
    return this.entries.get(type)?.onDead;
  }
}
