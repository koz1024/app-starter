export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JobPayload = { [key: string]: JsonValue };

export interface JobRun<P extends JobPayload = JobPayload> {
  id: number;
  type: string;
  payload: P;
  attempt: number;
  plannedAt: Date;
}

export type JobHandler<P extends JobPayload = JobPayload> = (job: JobRun<P>) => Promise<void>;

export interface JobTypeOptions {
  maxAttempts?: number;
  /**
   * Called when a job of the type dies (last try, `PermanentJobError`, or its worker stopped on the last try).
   * Must be idempotent. A failure is logged and changes nothing.
   */
  onDead?: (job: DeadJobNotice) => Promise<void>;
}

export interface DeadJobNotice {
  id: number;
  payload: JobPayload;
}

export interface EnqueueInput {
  type: string;
  payload: JobPayload;
  runAt?: Date;
  uniqueKey?: string;
}

export type Recurrence =
  | { kind: 'interval'; minutes: number }
  | { kind: 'daily'; at: string; timezone: string };

export interface ScheduleInput {
  key: string;
  type: string;
  payload: JobPayload;
  recurrence: Recurrence;
}

/** Thrown by a handler to mark a failure as permanent: the job becomes dead at once. */
export class PermanentJobError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentJobError';
  }
}
