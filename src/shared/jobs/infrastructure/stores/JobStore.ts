import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, lte, notExists, notInArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import { APP_DB } from '../../../persistence/PersistenceModule';
import type { AppDb } from '../../../persistence/db';
import { isDuplicateKeyError } from '../../../persistence/isDuplicateKeyError';
import type { JobPayload, JobRun } from '../../jobTypes';
import { jobs, type NewJobRow } from '../schemas/jobs';

export type ClaimedJob = JobRun & { uniqueKey: string | null; claimToken: string };

export interface DeadJob {
  id: number;
  type: string;
  payload: string;
  attempts: number;
  lastError: string | null;
  finishedAt: Date | null;
}

export type RetryResult =
  | { ok: true }
  | { ok: false; reason: 'not_found' | 'not_dead' }
  | { ok: false; reason: 'key_waiting'; uniqueKey: string; waitingId: number };

/** A job taken back from a worker that stopped. */
export interface ReleasedJob {
  id: number;
  type: string;
  payload: JobPayload;
  dead: boolean;
}

/** Identifies a claim: the row id and the token the claim was given. */
export interface ClaimRef {
  id: number;
  claimToken: string;
}

export const WORKER_STOPPED_ERROR = 'The worker stopped before the job finished';

/** The queue's table. Every state change of a claimed job matches on `claimToken`, so a lost claim changes nothing. */
@Injectable()
export class JobStore {
  constructor(@Inject(APP_DB) private readonly db: AppDb) {}

  /** The new id, or null when a job with the same key is already waiting (`waitingKey` collided). */
  async insert(row: NewJobRow): Promise<number | null> {
    try {
      const result = await this.db.insert(jobs).values(row);
      return result[0].insertId;
    } catch (error) {
      if (isDuplicateKeyError(error)) return null;
      throw error;
    }
  }

  /**
   * Claims up to `limit` due waiting jobs of `types`, in `runAt, id` order, skipping a job whose key is held by
   * another running or retrying job. Rows are locked with `skip locked`, so processes never take the same row.
   */
  async claim(types: string[], limit: number, now: Date, leaseMs: number): Promise<ClaimedJob[]> {
    if (types.length === 0 || limit <= 0) return [];
    const lockedUntil = new Date(now.getTime() + leaseMs);
    return this.db.transaction(
      async (tx) => {
        const holder = alias(jobs, 'holder');
        const rows = await tx
          .select()
          .from(jobs)
          .where(
            and(
              eq(jobs.status, 'waiting'),
              lte(jobs.runAt, now),
              inArray(jobs.type, types),
              or(
                isNull(jobs.uniqueKey),
                isNotNull(jobs.activeKey),
                notExists(tx.select({ one: sql`1` }).from(holder).where(eq(holder.activeKey, jobs.uniqueKey))),
              ),
            ),
          )
          .orderBy(asc(jobs.runAt), asc(jobs.id))
          .limit(limit)
          .for('update', { skipLocked: true });
        const claimed: ClaimedJob[] = [];
        for (const row of rows) {
          const claimToken = randomUUID();
          try {
            await tx
              .update(jobs)
              .set({
                status: 'running',
                attempts: row.attempts + 1,
                claimToken,
                lockedUntil,
                waitingKey: null,
                activeKey: row.uniqueKey,
              })
              .where(eq(jobs.id, row.id));
          } catch (error) {
            if (isDuplicateKeyError(error)) continue; // another job took the key's active slot first
            throw error;
          }
          claimed.push({
            id: row.id,
            type: row.type,
            payload: JSON.parse(row.payload),
            attempt: row.attempts + 1,
            plannedAt: row.plannedAt,
            uniqueKey: row.uniqueKey,
            claimToken,
          });
        }
        return claimed;
      },
      { isolationLevel: 'read committed' },
    );
  }

  async renew(tokens: string[], lockedUntil: Date): Promise<void> {
    if (tokens.length === 0) return;
    await this.db
      .update(jobs)
      .set({ lockedUntil })
      .where(and(eq(jobs.status, 'running'), inArray(jobs.claimToken, tokens)));
  }

  async succeed(job: ClaimRef, now: Date): Promise<boolean> {
    return this.finish(job, 'succeeded', now, null);
  }

  async bury(job: ClaimRef, now: Date, error: string): Promise<boolean> {
    return this.finish(job, 'dead', now, error);
  }

  /** Back to `waiting` for another try. `activeKey` is kept, so jobs with the same key stay in order. */
  async retryLater(job: ClaimRef, runAt: Date, error: string): Promise<boolean> {
    const where = and(eq(jobs.id, job.id), eq(jobs.claimToken, job.claimToken), eq(jobs.status, 'running'));
    const base = { status: 'waiting', runAt, lastError: error, claimToken: null, lockedUntil: null };
    try {
      const result = await this.db.update(jobs).set({ ...base, waitingKey: sql`${jobs.uniqueKey}` }).where(where);
      return result[0].affectedRows > 0;
    } catch (e) {
      if (!isDuplicateKeyError(e)) throw e;
      // A second job with this key is already waiting behind this one: this one waits without the waiting slot.
      const result = await this.db.update(jobs).set({ ...base, waitingKey: null }).where(where);
      return result[0].affectedRows > 0;
    }
  }

  /**
   * Takes back running jobs whose claim ran out. With tries left they wait again at once, otherwise they are dead.
   * Returns what was done, for logging and for the `onDead` hooks.
   */
  async releaseExpired(
    types: string[],
    now: Date,
    maxAttemptsOf: (type: string) => number,
  ): Promise<ReleasedJob[]> {
    if (types.length === 0) return [];
    return this.db.transaction(
      async (tx) => {
        const rows = await tx
          .select()
          .from(jobs)
          .where(and(eq(jobs.status, 'running'), lt(jobs.lockedUntil, now), inArray(jobs.type, types)))
          .for('update', { skipLocked: true });
        const done: ReleasedJob[] = [];
        for (const row of rows) {
          const dead = row.attempts >= maxAttemptsOf(row.type);
          const base = { claimToken: null, lockedUntil: null, lastError: WORKER_STOPPED_ERROR };
          if (dead) {
            await tx
              .update(jobs)
              .set({ ...base, status: 'dead', finishedAt: now, waitingKey: null, activeKey: null })
              .where(eq(jobs.id, row.id));
          } else {
            const waiting = { ...base, status: 'waiting', runAt: now };
            try {
              await tx.update(jobs).set({ ...waiting, waitingKey: row.uniqueKey }).where(eq(jobs.id, row.id));
            } catch (error) {
              if (!isDuplicateKeyError(error)) throw error;
              await tx.update(jobs).set({ ...waiting, waitingKey: null }).where(eq(jobs.id, row.id));
            }
          }
          done.push({ id: row.id, type: row.type, payload: JSON.parse(row.payload), dead });
        }
        return done;
      },
      { isolationLevel: 'read committed' },
    );
  }

  /** The newest dead jobs (by `finishedAt`) and how many there are in all. */
  async findDead(filter: { type?: string; limit: number }): Promise<{ rows: DeadJob[]; total: number }> {
    const where = filter.type
      ? and(eq(jobs.status, 'dead'), eq(jobs.type, filter.type))
      : eq(jobs.status, 'dead');
    const rows = await this.db
      .select({
        id: jobs.id,
        type: jobs.type,
        payload: jobs.payload,
        attempts: jobs.attempts,
        lastError: jobs.lastError,
        finishedAt: jobs.finishedAt,
      })
      .from(jobs)
      .where(where)
      .orderBy(desc(jobs.finishedAt), desc(jobs.id))
      .limit(filter.limit);
    const counted = await this.db.select({ total: sql<number>`count(*)` }).from(jobs).where(where);
    return { rows, total: Number(counted[0]?.total ?? 0) };
  }

  /** Ids of the dead jobs of one type, oldest first. */
  async findDeadIds(type: string): Promise<number[]> {
    const rows = await this.db
      .select({ id: jobs.id })
      .from(jobs)
      .where(and(eq(jobs.status, 'dead'), eq(jobs.type, type)))
      .orderBy(asc(jobs.finishedAt), asc(jobs.id));
    return rows.map((r) => r.id);
  }

  /** Puts a dead job back in the queue with the full set of tries. */
  async retryDead(id: number, now: Date): Promise<RetryResult> {
    return this.db.transaction(
      async (tx) => {
        const found = await tx.select().from(jobs).where(eq(jobs.id, id)).limit(1).for('update');
        const row = found[0];
        if (!row) return { ok: false, reason: 'not_found' };
        if (row.status !== 'dead') return { ok: false, reason: 'not_dead' };
        const waitingHolder = async (): Promise<RetryResult | null> => {
          if (!row.uniqueKey) return null;
          const holder = await tx.select({ id: jobs.id }).from(jobs).where(eq(jobs.waitingKey, row.uniqueKey)).limit(1);
          return holder[0] ? { ok: false, reason: 'key_waiting', uniqueKey: row.uniqueKey, waitingId: holder[0].id } : null;
        };
        const blocked = await waitingHolder();
        if (blocked) return blocked;
        try {
          await tx
            .update(jobs)
            .set({ status: 'waiting', runAt: now, attempts: 0, finishedAt: null, waitingKey: row.uniqueKey })
            .where(eq(jobs.id, id));
        } catch (error) {
          if (!isDuplicateKeyError(error)) throw error;
          return (await waitingHolder()) ?? { ok: false, reason: 'not_dead' };
        }
        return { ok: true };
      },
      { isolationLevel: 'read committed' },
    );
  }

  /** Waiting jobs of types this process has no handler for, for the startup warning. */
  async countWaitingOfOtherTypes(types: string[]): Promise<{ type: string; count: number }[]> {
    const where = types.length > 0
      ? and(eq(jobs.status, 'waiting'), notInArray(jobs.type, types))
      : eq(jobs.status, 'waiting');
    const rows = await this.db
      .select({ type: jobs.type, count: sql<number>`count(*)` })
      .from(jobs)
      .where(where)
      .groupBy(jobs.type);
    return rows.map((r) => ({ type: r.type, count: Number(r.count) }));
  }

  private async finish(job: ClaimRef, status: 'succeeded' | 'dead', now: Date, error: string | null): Promise<boolean> {
    const result = await this.db
      .update(jobs)
      .set({
        status,
        finishedAt: now,
        waitingKey: null,
        activeKey: null,
        claimToken: null,
        lockedUntil: null,
        ...(error === null ? {} : { lastError: error }),
      })
      .where(and(eq(jobs.id, job.id), eq(jobs.claimToken, job.claimToken), eq(jobs.status, 'running')));
    return result[0].affectedRows > 0;
  }
}
