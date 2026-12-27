import { JobStore, type ClaimedJob, type ClaimRef, type ReleasedJob } from '../infrastructure/stores/JobStore';
import type { NewJobRow } from '../infrastructure/schemas/jobs';

/** In-memory JobStore for unit tests. Records calls; the claim queue and failures are set by the test. */
export class FakeJobStore extends JobStore {
  inserted: NewJobRow[] = [];
  /** Keys that count as "already waiting": a second insert returns null. */
  waitingKeys = new Set<string>();
  toClaim: ClaimedJob[] = [];
  claimCalls: { types: string[]; limit: number; now: Date; leaseMs: number }[] = [];
  succeeded: ClaimRef[] = [];
  buried: { job: ClaimRef; error: string }[] = [];
  retried: { job: ClaimRef; runAt: Date; error: string }[] = [];
  renewed: string[][] = [];
  /** When true, succeed/bury/retryLater report a lost claim. */
  claimLost = false;
  failClaim: Error | null = null;
  expired: ReleasedJob[] = [];
  otherTypes: { type: string; count: number }[] = [];
  private nextId = 1;

  constructor() {
    super(null as never);
  }

  async insert(row: NewJobRow): Promise<number | null> {
    if (row.waitingKey) {
      if (this.waitingKeys.has(row.waitingKey)) return null;
      this.waitingKeys.add(row.waitingKey);
    }
    this.inserted.push(row);
    return this.nextId++;
  }

  async claim(types: string[], limit: number, now: Date, leaseMs: number): Promise<ClaimedJob[]> {
    this.claimCalls.push({ types, limit, now, leaseMs });
    if (this.failClaim) throw this.failClaim;
    return this.toClaim.splice(0, limit);
  }

  async renew(tokens: string[]): Promise<void> {
    this.renewed.push(tokens);
  }

  async succeed(job: ClaimRef): Promise<boolean> {
    this.succeeded.push(job);
    return !this.claimLost;
  }

  async bury(job: ClaimRef, _now: Date, error: string): Promise<boolean> {
    this.buried.push({ job, error });
    return !this.claimLost;
  }

  async retryLater(job: ClaimRef, runAt: Date, error: string): Promise<boolean> {
    this.retried.push({ job, runAt, error });
    return !this.claimLost;
  }

  async releaseExpired(): Promise<ReleasedJob[]> {
    return this.expired.splice(0);
  }

  async countWaitingOfOtherTypes(): Promise<{ type: string; count: number }[]> {
    return this.otherTypes;
  }
}
