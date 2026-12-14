import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, ne, or, sql } from 'drizzle-orm';
import { APP_DB } from '../../../../shared/persistence/PersistenceModule';
import type { AppDb } from '../../../../shared/persistence/db';
import { isDuplicateKeyError } from '../../../../shared/persistence/isDuplicateKeyError';
import { subscriptions } from '../schemas/subscriptions';
import { Subscription } from '../../domain/models/Subscription';

@Injectable()
export class SubscriptionStore {
  constructor(@Inject(APP_DB) private readonly db: AppDb) {}

  async findAll(ownerId?: number): Promise<Subscription[]> {
    const rows = await this.db
      .select()
      .from(subscriptions)
      .where(this.visible(ownerId))
      .orderBy(subscriptions.createdAt);
    return rows.map((r) => this.toModel(r));
  }

  async findById(id: number, ownerId?: number): Promise<Subscription | null> {
    const rows = await this.db.select().from(subscriptions)
      .where(and(eq(subscriptions.id, id), this.visible(ownerId))).limit(1);
    return rows[0] ? this.toModel(rows[0]) : null;
  }

  async findPaginated(offset: number, limit: number, ownerId?: number): Promise<{ rows: Subscription[]; total: number }> {
    const where = this.visible(ownerId);
    const [rows, countRows] = await Promise.all([
      this.db
        .select()
        .from(subscriptions)
        .where(where)
        .orderBy(subscriptions.createdAt)
        .limit(limit)
        .offset(offset),
      this.db
        .select({ count: sql<number>`count(*)` })
        .from(subscriptions)
        .where(where),
    ]);
    return { rows: rows.map((r) => this.toModel(r)), total: Number(countRows[0]?.count ?? 0) };
  }

  /** The owner list: newest first, optionally one status. */
  async findFiltered(
    filter: { status?: string },
    offset: number,
    limit: number,
    ownerId?: number,
  ): Promise<{ rows: Subscription[]; total: number }> {
    const where = filter.status
      ? and(this.visible(ownerId), eq(subscriptions.status, filter.status))
      : this.visible(ownerId);
    const [rows, countRows] = await Promise.all([
      this.db.select().from(subscriptions).where(where)
        .orderBy(desc(subscriptions.createdAt), desc(subscriptions.id))
        .limit(limit)
        .offset(offset),
      this.db.select({ count: sql<number>`count(*)` }).from(subscriptions).where(where),
    ]);
    return { rows: rows.map((r) => this.toModel(r)), total: Number(countRows[0]?.count ?? 0) };
  }

  async findByReference(subscriptionReference: string): Promise<Subscription | null> {
    const rows = await this.db.select().from(subscriptions)
      .where(and(eq(subscriptions.subscriptionReference, subscriptionReference), isNull(subscriptions.deletedAt)))
      .limit(1);
    return rows[0] ? this.toModel(rows[0]) : null;
  }

  async findByFirstChargeId(firstChargeId: number): Promise<Subscription | null> {
    const rows = await this.db.select().from(subscriptions)
      .where(and(eq(subscriptions.firstChargeId, firstChargeId), isNull(subscriptions.deletedAt)))
      .limit(1);
    return rows[0] ? this.toModel(rows[0]) : null;
  }

  /** Inserts the subscription; when its `subscriptionReference` exists already (a webhook replay) returns that row and `created: false`. */
  async createIfAbsent(data: typeof subscriptions.$inferInsert): Promise<{ subscription: Subscription; created: boolean }> {
    try {
      return { subscription: await this.create(data), created: true };
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      const existing = await this.findByReference(data.subscriptionReference);
      if (!existing) throw error;
      return { subscription: existing, created: false };
    }
  }

  /**
   * Writes Stripe's state of the subscription only when the row still holds the `previous` status and
   * cancel flag; true when this call made the change (so concurrent syncs publish a flip once).
   */
  async applyStateIfUnchanged(previous: Subscription, next: {
    status: string;
    currentPeriodEnd: Date | null;
    cancelAtPeriodEnd: boolean;
    canceledAt: Date | null;
    endedAt: Date | null;
  }): Promise<boolean> {
    const [result] = await this.db.update(subscriptions).set(next).where(and(
      eq(subscriptions.id, previous.id),
      eq(subscriptions.status, previous.status),
      eq(subscriptions.cancelAtPeriodEnd, previous.cancelAtPeriodEnd),
    ));
    return result.affectedRows > 0;
  }

  /** Records the first paid charge once; true when this call set it. */
  async setFirstPaidChargeIfUnset(id: number, chargeId: number): Promise<boolean> {
    const [result] = await this.db.update(subscriptions).set({ firstPaidChargeId: chargeId })
      .where(and(eq(subscriptions.id, id), isNull(subscriptions.firstPaidChargeId)));
    return result.affectedRows > 0;
  }

  /** Remembers the failure being published; true only for a key different from the last one (a duplicate event changes nothing). */
  async markPaymentFailure(id: number, failureKey: string): Promise<boolean> {
    const [result] = await this.db.update(subscriptions).set({ lastPaymentFailureKey: failureKey })
      .where(and(
        eq(subscriptions.id, id),
        or(isNull(subscriptions.lastPaymentFailureKey), ne(subscriptions.lastPaymentFailureKey, failureKey)),
      ));
    return result.affectedRows > 0;
  }

  async create(data: typeof subscriptions.$inferInsert): Promise<Subscription> {
    const result = await this.db.insert(subscriptions).values(data);
    const created = await this.findById(result[0].insertId);
    if (!created) throw new Error('Failed to retrieve created subscription');
    return created;
  }

  async update(id: number, data: Partial<typeof subscriptions.$inferInsert>, ownerId?: number): Promise<Subscription | null> {
    await this.db.update(subscriptions).set(data).where(this.owned(id, ownerId));
    return this.findById(id, ownerId);
  }

  async softDelete(id: number, ownerId?: number): Promise<void> {
    await this.db.update(subscriptions)
      .set({ deletedAt: new Date() })
      .where(this.owned(id, ownerId));
  }

  /** Soft-delete filter, plus `owner_id = ownerId` when an owner is passed. */
  private visible(ownerId?: number) {
    return ownerId === undefined
      ? isNull(subscriptions.deletedAt)
      : and(isNull(subscriptions.deletedAt), eq(subscriptions.ownerId, ownerId));
  }

  private owned(id: number, ownerId?: number) {
    return ownerId === undefined
      ? eq(subscriptions.id, id)
      : and(eq(subscriptions.id, id), eq(subscriptions.ownerId, ownerId));
  }

  private toModel(row: typeof subscriptions.$inferSelect): Subscription {
    return new Subscription({
      id: row.id,
      payerId: row.payerId,
      productId: row.productId,
      priceId: row.priceId,
      providerId: row.providerId,
      firstChargeId: row.firstChargeId,
      firstPaidChargeId: row.firstPaidChargeId,
      subscriptionReference: row.subscriptionReference,
      status: row.status,
      currentPeriodEnd: row.currentPeriodEnd,
      cancelAtPeriodEnd: row.cancelAtPeriodEnd,
      canceledAt: row.canceledAt,
      endedAt: row.endedAt,
      lastPaymentFailureKey: row.lastPaymentFailureKey,
      ownerId: row.ownerId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }
}
