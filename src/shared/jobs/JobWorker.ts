import { Inject, Injectable, Logger, type BeforeApplicationShutdown, type OnApplicationBootstrap } from '@nestjs/common';
import { JobScheduleStore } from './infrastructure/stores/JobScheduleStore';
import { JobStore, type ClaimedJob } from './infrastructure/stores/JobStore';
import { JobRegistry } from './JobRegistry';
import { JOBS_CONFIG, type JobsConfig } from './jobsConfig';
import { PermanentJobError, type JobPayload } from './jobTypes';
import { retryDelayMs } from './retryDelay';
import { errorKind } from './safeJobError';

const MAX_ERROR_LENGTH = 1000;

function describeError(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return text.slice(0, MAX_ERROR_LENGTH);
}

/** Polls the queue, runs claimed jobs and keeps their claims alive. Stops claiming before the HTTP server closes. */
@Injectable()
export class JobWorker implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly log = new Logger(JobWorker.name);
  private readonly running = new Map<string, ClaimedJob>();
  private readonly tasks = new Set<Promise<void>>();
  private pass: Promise<void> | null = null;
  private pollTimer: NodeJS.Timeout | undefined;
  private renewTimer: NodeJS.Timeout | undefined;
  private polling = false;
  private stopping = false;
  private filledAll = false;

  constructor(
    private readonly registry: JobRegistry,
    private readonly jobs: JobStore,
    private readonly schedules: JobScheduleStore,
    @Inject(JOBS_CONFIG) private readonly config: JobsConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.workerOn) {
      this.log.log('Job worker is off (JOBS_WORKER=off)');
      return;
    }
    this.log.log(`Job worker is on (${this.config.concurrency} at a time, polling every ${this.config.pollMs} ms)`);
    void this.warnAboutUnknownTypes();
    this.polling = true;
    this.scheduleNext(0);
  }

  /** One pass: take back expired claims, enqueue due schedules, claim for the free slots. Passes never overlap. */
  poll(now: Date = new Date()): Promise<void> {
    if (this.pass) return this.pass;
    const pass = this.runPass(now).finally(() => {
      if (this.pass === pass) this.pass = null;
    });
    this.pass = pass;
    return pass;
  }

  /** Resolves when no job is running. */
  async idle(): Promise<void> {
    while (this.tasks.size > 0) await Promise.allSettled([...this.tasks]);
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.stopping = true;
    this.polling = false;
    clearTimeout(this.pollTimer);
    if (this.pass) await this.pass.catch(() => undefined);
    if (this.tasks.size > 0 && this.config.shutdownMs > 0) {
      let timer: NodeJS.Timeout | undefined;
      const limit = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, this.config.shutdownMs);
      });
      await Promise.race([this.idle(), limit]);
      clearTimeout(timer);
    }
    const left = this.running.size;
    this.stopRenewing();
    if (left === 0) {
      if (this.config.workerOn) this.log.log('Job worker stopped');
    } else {
      this.log.warn(`Job worker stopped with ${left} jobs still running`);
    }
  }

  private async warnAboutUnknownTypes(): Promise<void> {
    try {
      for (const { type, count } of await this.jobs.countWaitingOfOtherTypes(this.registry.types())) {
        this.log.warn(`${count} waiting jobs of type "${type}" have no handler`);
      }
    } catch (error) {
      this.log.warn(`Could not check for waiting jobs without a handler: ${describeError(error)}`);
    }
  }

  private scheduleNext(delayMs: number): void {
    clearTimeout(this.pollTimer);
    if (!this.polling || this.stopping) return;
    this.pollTimer = setTimeout(() => {
      void this.poll().finally(() => this.scheduleNext(this.config.pollMs));
    }, delayMs);
    this.pollTimer.unref();
  }

  private async runPass(now: Date): Promise<void> {
    this.filledAll = false;
    try {
      const types = this.registry.types();
      const released = await this.jobs.releaseExpired(types, now, (t) => this.registry.maxAttemptsOf(t));
      for (const r of released) {
        this.log.warn(`Job ${r.id} (${r.type}) ${r.dead ? 'is dead: its worker stopped' : 'is queued again: its worker stopped'}`);
        if (r.dead) await this.notifyDead(r);
      }
      await this.schedules.enqueueDue(types, now);
      if (this.stopping) return;
      const free = this.config.concurrency - this.running.size;
      if (free <= 0) return;
      const claimed = await this.jobs.claim(types, free, now, this.config.leaseMs);
      for (const job of claimed) this.start(job);
      this.filledAll = claimed.length === free;
    } catch (error) {
      this.log.error(`Job poll failed: ${describeError(error)}`);
    }
  }

  private start(job: ClaimedJob): void {
    this.running.set(job.claimToken, job);
    this.startRenewing();
    const task = this.execute(job).finally(() => {
      this.running.delete(job.claimToken);
      this.tasks.delete(task);
      if (this.running.size === 0 && !this.stopping) this.stopRenewing();
      if (this.filledAll && this.polling && !this.stopping) {
        this.filledAll = false;
        this.scheduleNext(0); // a slot freed after a full pass: look again at once
      }
    });
    this.tasks.add(task);
  }

  private async execute(job: ClaimedJob): Promise<void> {
    const max = this.registry.maxAttemptsOf(job.type);
    const label = `Job ${job.id} (${job.type})`;
    try {
      let failure: unknown;
      let failed = false;
      try {
        await this.registry.handlerOf(job.type)({
          id: job.id,
          type: job.type,
          payload: job.payload,
          attempt: job.attempt,
          plannedAt: job.plannedAt,
        });
      } catch (error) {
        failed = true;
        failure = error;
      }
      let kept: boolean;
      if (!failed) {
        kept = await this.jobs.succeed(job, new Date());
      } else {
        const message = describeError(failure);
        const permanent = failure instanceof PermanentJobError;
        if (permanent || job.attempt >= max) {
          await this.notifyDead(job);
          kept = await this.jobs.bury(job, new Date(), message);
          if (kept) this.log.error(`${label} is dead after ${job.attempt} tries: ${message}`);
        } else {
          this.log.warn(`${label} failed, try ${job.attempt} of ${max}: ${message}`);
          kept = await this.jobs.retryLater(job, new Date(Date.now() + retryDelayMs(job.attempt)), message);
        }
      }
      if (!kept) this.log.warn(`${label} lost its claim, its result was ignored`);
    } catch (error) {
      // The database failed while saving the result: the claim runs out and the job is taken back.
      this.log.error(`${label}: could not save the result: ${describeError(error)}`);
    }
  }

  /** Runs the type's `onDead` hook. The job is dead whether or not the hook works. */
  private async notifyDead(job: { id: number; type: string; payload: JobPayload }): Promise<void> {
    const onDead = this.registry.onDeadOf(job.type);
    if (!onDead) return;
    try {
      await onDead({ id: job.id, payload: job.payload });
    } catch (error) {
      // The kind only: the message of a database error holds row values.
      this.log.error(`Job ${job.id} (${job.type}): onDead failed: ${errorKind(error)}`);
    }
  }

  private startRenewing(): void {
    if (this.renewTimer) return;
    const every = Math.max(1, Math.floor(this.config.leaseMs / 3));
    this.renewTimer = setInterval(() => {
      const tokens = [...this.running.keys()];
      this.jobs.renew(tokens, new Date(Date.now() + this.config.leaseMs)).catch((error) => {
        this.log.warn(`Could not renew job claims: ${describeError(error)}`);
      });
    }, every);
    this.renewTimer.unref();
  }

  private stopRenewing(): void {
    clearInterval(this.renewTimer);
    this.renewTimer = undefined;
  }
}
