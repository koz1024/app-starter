import { Inject, Injectable } from '@nestjs/common';
import { asc, eq, inArray } from 'drizzle-orm';
import { APP_DB } from '../../../../shared/persistence/PersistenceModule';
import type { AppDb } from '../../../../shared/persistence/db';
import { charge_refunds } from '../schemas/charge_refunds';
import { charges } from '../schemas/charges';
import { ChargeRefund } from '../../domain/models/ChargeRefund';
import { Money } from '../../domain/valueObjects/Money';

@Injectable()
export class ChargeRefundStore {
  constructor(@Inject(APP_DB) private readonly db: AppDb) {}

  async findById(id: number): Promise<ChargeRefund | null> {
    const rows = await this.db.select().from(charge_refunds).where(eq(charge_refunds.id, id)).limit(1);
    return rows[0] ? this.toModel(rows[0]) : null;
  }

  /** A charge's refunds, oldest first. */
  async findByChargeId(chargeId: number): Promise<ChargeRefund[]> {
    const rows = await this.db.select().from(charge_refunds)
      .where(eq(charge_refunds.chargeId, chargeId))
      .orderBy(asc(charge_refunds.createdAt), asc(charge_refunds.id));
    return rows.map((r) => this.toModel(r));
  }

  async create(data: typeof charge_refunds.$inferInsert): Promise<ChargeRefund> {
    const result = await this.db.insert(charge_refunds).values(data);
    const created = await this.findById(result[0].insertId);
    if (!created) throw new Error('Failed to retrieve created charge refund');
    return created;
  }

  /** What is already recorded against a charge, in cents: pending plus succeeded refunds. */
  async sumRecordedCents(chargeId: number): Promise<number> {
    const rows = await this.db.select().from(charge_refunds)
      .where(eq(charge_refunds.chargeId, chargeId));
    return rows
      .filter((r) => r.status === 'pending' || r.status === 'succeeded')
      .reduce((sum, r) => sum + Money.fromExisting(r.amount).toCents(), 0);
  }

  /**
   * Records the part of a cumulative refunded amount (Stripe's `amount_refunded`) not yet recorded, as one
   * `stripe` row. The charge row is locked for the read and the insert, so concurrent replays add it once.
   * Returns the new row and the recorded total before it, or null when nothing is new.
   */
  async recordCumulative(
    chargeId: number,
    cumulativeCents: number,
    data: Omit<typeof charge_refunds.$inferInsert, 'amount' | 'chargeId'>,
  ): Promise<{ refund: ChargeRefund; diffCents: number } | null> {
    return this.db.transaction(async (tx) => {
      await tx.select({ id: charges.id }).from(charges).where(eq(charges.id, chargeId)).for('update');
      const rows = await tx.select().from(charge_refunds).where(eq(charge_refunds.chargeId, chargeId));
      const recorded = rows
        .filter((r) => r.status === 'pending' || r.status === 'succeeded')
        .reduce((sum, r) => sum + Money.fromExisting(r.amount).toCents(), 0);
      const diffCents = cumulativeCents - recorded;
      if (diffCents <= 0) return null;
      const result = await tx.insert(charge_refunds).values({ ...data, chargeId, amount: Money.fromCents(diffCents).toString() });
      const found = await tx.select().from(charge_refunds).where(eq(charge_refunds.id, result[0].insertId)).limit(1);
      if (!found[0]) throw new Error('Failed to retrieve created charge refund');
      return { refund: this.toModel(found[0]), diffCents };
    });
  }

  /**
   * Inserts pending refund rows only if they fit in `limitCents` next to what is recorded, with the charge row locked.
   * Returns null when they don't fit, and 'duplicate' when an item already has a pending or succeeded refund.
   */
  async createWithinLimit(
    chargeId: number,
    limitCents: number,
    rows: (typeof charge_refunds.$inferInsert)[],
  ): Promise<ChargeRefund[] | 'duplicate' | null> {
    return this.db.transaction(async (tx) => {
      await tx.select({ id: charges.id }).from(charges).where(eq(charges.id, chargeId)).for('update');
      const existing = await tx.select().from(charge_refunds).where(eq(charge_refunds.chargeId, chargeId));
      const live = existing.filter((r) => r.status === 'pending' || r.status === 'succeeded');
      const wanted = new Set(rows.map((r) => r.chargeItemId).filter((id): id is number => id != null));
      if (live.some((r) => r.chargeItemId !== null && wanted.has(r.chargeItemId))) return 'duplicate';
      const recorded = live.reduce((sum, r) => sum + Money.fromExisting(r.amount).toCents(), 0);
      const total = rows.reduce((sum, r) => sum + Money.fromExisting(r.amount as string).toCents(), 0);
      if (recorded + total > limitCents) return null;
      const created: ChargeRefund[] = [];
      for (const row of rows) {
        const result = await tx.insert(charge_refunds).values(row);
        const found = await tx.select().from(charge_refunds).where(eq(charge_refunds.id, result[0].insertId)).limit(1);
        if (!found[0]) throw new Error('Failed to retrieve created charge refund');
        created.push(this.toModel(found[0]));
      }
      return created;
    });
  }

  async setStatus(ids: number[], status: 'succeeded' | 'failed', providerReference?: string): Promise<void> {
    if (ids.length === 0) return;
    await this.db.update(charge_refunds)
      .set(providerReference === undefined ? { status } : { status, providerReference })
      .where(inArray(charge_refunds.id, ids));
  }

  private toModel(row: typeof charge_refunds.$inferSelect): ChargeRefund {
    return new ChargeRefund({
      id: row.id,
      chargeId: row.chargeId,
      chargeItemId: row.chargeItemId,
      amount: row.amount,
      source: row.source,
      status: row.status,
      providerReference: row.providerReference,
      ownerId: row.ownerId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }
}
