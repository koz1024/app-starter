import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { APP_DB } from '../../../../shared/persistence/PersistenceModule';
import type { AppDb } from '../../../../shared/persistence/db';
import { charge_items } from '../schemas/charge_items';
import { ChargeItem } from '../../domain/models/ChargeItem';

/** Items are written with their charge (`ChargeStore.createWithItems`); this store reads them and stamps refunds. */
@Injectable()
export class ChargeItemStore {
  constructor(@Inject(APP_DB) private readonly db: AppDb) {}

  /** A charge's items in position order (0 is the main item). */
  async findByChargeId(chargeId: number): Promise<ChargeItem[]> {
    const rows = await this.db.select().from(charge_items)
      .where(eq(charge_items.chargeId, chargeId))
      .orderBy(asc(charge_items.position), asc(charge_items.id));
    return rows.map((r) => this.toModel(r));
  }

  /** The items of several charges at once, ordered by charge, then position. */
  async findByChargeIds(chargeIds: number[]): Promise<ChargeItem[]> {
    if (chargeIds.length === 0) return [];
    const rows = await this.db.select().from(charge_items)
      .where(inArray(charge_items.chargeId, chargeIds))
      .orderBy(asc(charge_items.chargeId), asc(charge_items.position), asc(charge_items.id));
    return rows.map((r) => this.toModel(r));
  }

  /** Stamps `refundedAt` on the given items of a charge (items already refunded keep their date). */
  async markRefunded(chargeId: number, itemIds: number[], at: Date = new Date()): Promise<void> {
    if (itemIds.length === 0) return;
    await this.db.update(charge_items).set({ refundedAt: at })
      .where(and(
        eq(charge_items.chargeId, chargeId),
        inArray(charge_items.id, itemIds),
        isNull(charge_items.refundedAt),
      ));
  }

  private toModel(row: typeof charge_items.$inferSelect): ChargeItem {
    return new ChargeItem({
      id: row.id,
      chargeId: row.chargeId,
      priceId: row.priceId,
      productId: row.productId,
      amount: row.amount,
      position: row.position,
      refundedAt: row.refundedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }
}
