import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import { APP_DB } from '../../../../shared/persistence/PersistenceModule';
import type { AppDb } from '../../../../shared/persistence/db';
import { toDateOrNull } from '../../../../shared/persistence/sqlDate';
import { charges } from '../schemas/charges';
import { charge_events } from '../schemas/charge_events';
import type { StatusCriterion } from '../../domain/services/effectiveChargeStatus';
import { charge_items, type NewChargeItemRow } from '../schemas/charge_items';
import { Charge } from '../../domain/models/Charge';

@Injectable()
export class ChargeStore {
  constructor(@Inject(APP_DB) private readonly db: AppDb) {}

  async findAll(ownerId?: number): Promise<Charge[]> {
    const rows = await this.db
      .select()
      .from(charges)
      .where(this.visible(ownerId))
      .orderBy(charges.createdAt);
    return rows.map((r) => this.toModel(r));
  }

  async findById(id: number, ownerId?: number): Promise<Charge | null> {
    const rows = await this.db.select().from(charges)
      .where(and(eq(charges.id, id), this.visible(ownerId))).limit(1);
    return rows[0] ? this.toModel(rows[0]) : null;
  }

  async findPaginated(offset: number, limit: number, ownerId?: number): Promise<{ rows: Charge[]; total: number }> {
    const where = this.visible(ownerId);
    const [rows, countRows] = await Promise.all([
      this.db
        .select()
        .from(charges)
        .where(where)
        .orderBy(charges.createdAt)
        .limit(limit)
        .offset(offset),
      this.db
        .select({ count: sql<number>`count(*)` })
        .from(charges)
        .where(where),
    ]);
    return { rows: rows.map((r) => this.toModel(r)), total: Number(countRows[0]?.count ?? 0) };
  }

  /** A context's pending, non-deleted charges, oldest first. */
  async findPendingByContext(contextType: string, contextId: number): Promise<Charge[]> {
    const rows = await this.db.select().from(charges)
      .where(and(
        eq(charges.contextType, contextType),
        eq(charges.contextId, contextId),
        eq(charges.status, 'pending'),
        isNull(charges.deletedAt),
      ))
      .orderBy(asc(charges.createdAt), asc(charges.id));
    return rows.map((r) => this.toModel(r));
  }

  /** Every non-deleted charge of a context, whatever its status. */
  async findByContext(contextType: string, contextId: number): Promise<Charge[]> {
    const rows = await this.db.select().from(charges)
      .where(and(
        eq(charges.contextType, contextType),
        eq(charges.contextId, contextId),
        isNull(charges.deletedAt),
      ))
      .orderBy(charges.createdAt);
    return rows.map((r) => this.toModel(r));
  }

  async findByProviderReference(providerReference: string): Promise<Charge | null> {
    const rows = await this.db.select().from(charges)
      .where(and(eq(charges.providerReference, providerReference), isNull(charges.deletedAt)))
      .limit(1);
    return rows[0] ? this.toModel(rows[0]) : null;
  }

  async findByPaymentReference(ref: string): Promise<Charge | null> {
    const rows = await this.db.select().from(charges)
      .where(and(eq(charges.paymentReference, ref), isNull(charges.deletedAt)))
      .limit(1);
    return rows[0] ? this.toModel(rows[0]) : null;
  }

  /**
   * The charge list, newest first. `refunded: true` keeps charges with any refund; an empty
   * `payerIds` matches nothing (the email filter found nobody).
   */
  async findFiltered(
    filter: { status?: string; refunded?: boolean; payerIds?: number[]; from?: Date; to?: Date },
    offset: number,
    limit: number,
    ownerId?: number,
  ): Promise<{ rows: Charge[]; total: number }> {
    const conditions: (SQL | undefined)[] = [this.visible(ownerId)];
    if (filter.status) conditions.push(eq(charges.status, filter.status));
    if (filter.refunded) conditions.push(ne(charges.refundState, 'none'));
    if (filter.payerIds) {
      if (filter.payerIds.length === 0) return { rows: [], total: 0 };
      conditions.push(inArray(charges.payerId, filter.payerIds));
    }
    if (filter.from) conditions.push(gte(charges.createdAt, filter.from));
    if (filter.to) conditions.push(lte(charges.createdAt, filter.to));
    const where = and(...conditions);
    const [rows, countRows] = await Promise.all([
      this.db.select().from(charges).where(where)
        .orderBy(desc(charges.createdAt), desc(charges.id))
        .limit(limit)
        .offset(offset),
      this.db.select({ count: sql<number>`count(*)` }).from(charges).where(where),
    ]);
    return { rows: rows.map((r) => this.toModel(r)), total: Number(countRows[0]?.count ?? 0) };
  }

  /** Paid charges whose `paid_at` is in [from, to). Paid is always effectively paid, so no failure join. */
  async findPaidBetween(from: Date, to: Date, ownerId?: number): Promise<Charge[]> {
    const rows = await this.db.select().from(charges)
      .where(and(eq(charges.status, 'paid'), gte(charges.paidAt, from), lt(charges.paidAt, to), this.visible(ownerId)))
      .orderBy(asc(charges.paidAt), asc(charges.id));
    return rows.map((r) => this.toModel(r));
  }

  /** Charges created in [from, to), grouped by stored status and whether a `failed` event ever happened. */
  async countByStatusCreatedBetween(
    from: Date, to: Date, ownerId?: number,
  ): Promise<{ status: string; everFailed: boolean; count: number }[]> {
    const failed = this.failedCharges();
    const everFailed = sql<number>`${failed.chargeId} IS NOT NULL`;
    const rows = await this.db
      .select({ status: charges.status, everFailed, count: sql<number>`count(*)` })
      .from(charges)
      .leftJoin(failed, eq(failed.chargeId, charges.id))
      .where(and(gte(charges.createdAt, from), lt(charges.createdAt, to), this.visible(ownerId)))
      .groupBy(charges.status, everFailed);
    return rows.map((r) => ({ status: r.status, everFailed: Boolean(Number(r.everFailed)), count: Number(r.count) }));
  }

  /**
   * Charges created in [from, to), newest first, with whether each ever failed. `statusCriteria`
   * are ORed (see `storedCriteriaFor`); none means every charge.
   */
  async findEffectiveFiltered(
    filter: { statusCriteria?: StatusCriterion[]; from?: Date; to?: Date },
    offset: number,
    limit: number,
    ownerId?: number,
  ): Promise<{ rows: { charge: Charge; everFailed: boolean }[]; total: number }> {
    const failed = this.failedCharges();
    const everFailed = sql<number>`${failed.chargeId} IS NOT NULL`;
    const conditions: (SQL | undefined)[] = [this.visible(ownerId)];
    if (filter.from) conditions.push(gte(charges.createdAt, filter.from));
    if (filter.to) conditions.push(lt(charges.createdAt, filter.to));
    if (filter.statusCriteria) {
      const ors = filter.statusCriteria.map((c) => and(
        eq(charges.status, c.status),
        c.everFailed === null ? undefined : c.everFailed ? isNotNull(failed.chargeId) : isNull(failed.chargeId),
      ));
      conditions.push(ors.length ? or(...ors) : sql`1 = 0`);
    }
    const where = and(...conditions);
    const [rows, countRows] = await Promise.all([
      this.db.select({ charge: charges, everFailed }).from(charges)
        .leftJoin(failed, eq(failed.chargeId, charges.id))
        .where(where)
        .orderBy(desc(charges.createdAt), desc(charges.id))
        .limit(limit).offset(offset),
      this.db.select({ count: sql<number>`count(*)` }).from(charges)
        .leftJoin(failed, eq(failed.chargeId, charges.id))
        .where(where),
    ]);
    return {
      rows: rows.map((r) => ({ charge: this.toModel(r.charge), everFailed: Boolean(Number(r.everFailed)) })),
      total: Number(countRows[0]?.count ?? 0),
    };
  }

  /** The materialised set of charges with a `failed` event (`charge_events.charge_id` has no index, so no correlated EXISTS). */
  private failedCharges() {
    return this.db.selectDistinct({ chargeId: charge_events.chargeId }).from(charge_events)
      .where(eq(charge_events.type, 'failed')).as('failed_charges');
  }

  /** The renewal charges of a subscription, newest first. */
  async findRenewalsBySubscriptionId(subscriptionId: number, ownerId?: number): Promise<Charge[]> {
    const rows = await this.db.select().from(charges)
      .where(and(eq(charges.subscriptionId, subscriptionId), eq(charges.kind, 'renewal'), this.visible(ownerId)))
      .orderBy(desc(charges.createdAt), desc(charges.id));
    return rows.map((r) => this.toModel(r));
  }

  /** Per payer: their latest charge and how many are paid, over the charges `visible` to the owner. */
  async activityByPayer(ownerId?: number): Promise<{ payerId: number; lastChargeAt: Date | null; paid: number }[]> {
    const rows = await this.db
      .select({
        payerId: charges.payerId,
        lastChargeAt: sql<string | null>`max(${charges.createdAt})`,
        paid: sql<number>`sum(case when ${charges.status} = 'paid' then 1 else 0 end)`,
      })
      .from(charges)
      .where(this.visible(ownerId))
      .groupBy(charges.payerId);
    return rows.map((r) => ({
      payerId: r.payerId,
      lastChargeAt: toDateOrNull(r.lastChargeAt),
      paid: Number(r.paid),
    }));
  }

  async existsForPayer(payerId: number, ownerId?: number): Promise<boolean> {
    const rows = await this.db.select({ id: charges.id }).from(charges)
      .where(and(eq(charges.payerId, payerId), this.visible(ownerId)))
      .limit(1);
    return rows.length > 0;
  }

  /** A payer's charges, newest first. */
  async findByPayerPaginated(
    payerId: number,
    offset: number,
    limit: number,
    ownerId?: number,
  ): Promise<{ rows: Charge[]; total: number }> {
    const where = and(eq(charges.payerId, payerId), this.visible(ownerId));
    const [rows, countRows] = await Promise.all([
      this.db.select().from(charges).where(where)
        .orderBy(desc(charges.createdAt), desc(charges.id))
        .limit(limit)
        .offset(offset),
      this.db.select({ count: sql<number>`count(*)` }).from(charges).where(where),
    ]);
    return { rows: rows.map((r) => this.toModel(r)), total: Number(countRows[0]?.count ?? 0) };
  }

  async create(data: typeof charges.$inferInsert): Promise<Charge> {
    const result = await this.db.insert(charges).values(data);
    const created = await this.findById(result[0].insertId);
    if (!created) throw new Error('Failed to retrieve created charge');
    return created;
  }

  /** Inserts a charge and its items in one transaction: either both are stored or neither. */
  async createWithItems(
    data: typeof charges.$inferInsert,
    items: Omit<NewChargeItemRow, 'chargeId'>[],
  ): Promise<Charge> {
    const chargeId = await this.db.transaction(async (tx) => {
      const result = await tx.insert(charges).values(data);
      const id = result[0].insertId;
      if (items.length > 0) {
        await tx.insert(charge_items).values(items.map((item) => ({ ...item, chargeId: id })));
      }
      return id;
    });
    const created = await this.findById(chargeId);
    if (!created) throw new Error('Failed to retrieve created charge');
    return created;
  }

  async update(id: number, data: Partial<typeof charges.$inferInsert>, ownerId?: number): Promise<Charge | null> {
    await this.db.update(charges).set(data).where(this.owned(id, ownerId));
    return this.findById(id, ownerId);
  }

  /**
   * Sets the status (and extras) only while the charge still has `from`; `true` for the one call
   * that did, race-safe because the check and the write are one statement.
   */
  async transitionStatus(
    id: number,
    from: string,
    data: Pick<Partial<typeof charges.$inferInsert>, 'status' | 'providerReference' | 'paymentReference' | 'paidAt'>,
  ): Promise<boolean> {
    const [result] = await this.db.update(charges).set(data)
      .where(and(eq(charges.id, id), eq(charges.status, from)));
    return result.affectedRows > 0;
  }

  async softDelete(id: number, ownerId?: number): Promise<void> {
    await this.db.update(charges)
      .set({ deletedAt: new Date() })
      .where(this.owned(id, ownerId));
  }

  /** Soft-delete filter, plus `owner_id = ownerId` when an owner is passed. */
  private visible(ownerId?: number) {
    return ownerId === undefined
      ? isNull(charges.deletedAt)
      : and(isNull(charges.deletedAt), eq(charges.ownerId, ownerId));
  }

  private owned(id: number, ownerId?: number) {
    return ownerId === undefined
      ? eq(charges.id, id)
      : and(eq(charges.id, id), eq(charges.ownerId, ownerId));
  }

  private toModel(row: typeof charges.$inferSelect): Charge {
    return new Charge({
      id: row.id,
      contextType: row.contextType,
      contextId: row.contextId,
      metadata: row.metadata,
      payerId: row.payerId,
      priceId: row.priceId,
      providerId: row.providerId,
      amount: row.amount,
      currencyCode: row.currencyCode,
      status: row.status,
      kind: row.kind,
      providerReference: row.providerReference,
      paymentReference: row.paymentReference,
      refundState: row.refundState,
      paidAt: row.paidAt,
      subscriptionId: row.subscriptionId,
      ownerId: row.ownerId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }
}
