import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, like, sql } from 'drizzle-orm';
import { APP_DB } from '../../../../shared/persistence/PersistenceModule';
import type { AppDb } from '../../../../shared/persistence/db';
import { prices } from '../schemas/prices';
import { Price } from '../../domain/models/Price';

@Injectable()
export class PriceStore {
  constructor(@Inject(APP_DB) private readonly db: AppDb) {}

  async findAll(ownerId?: number): Promise<Price[]> {
    const rows = await this.db
      .select()
      .from(prices)
      .where(this.visible(ownerId))
      .orderBy(prices.createdAt);
    return rows.map((r) => this.toModel(r));
  }

  async findById(id: number, ownerId?: number): Promise<Price | null> {
    const rows = await this.db.select().from(prices)
      .where(and(eq(prices.id, id), this.visible(ownerId))).limit(1);
    return rows[0] ? this.toModel(rows[0]) : null;
  }

  async findPaginated(offset: number, limit: number, ownerId?: number): Promise<{ rows: Price[]; total: number }> {
    const where = this.visible(ownerId);
    const [rows, countRows] = await Promise.all([
      this.db
        .select()
        .from(prices)
        .where(where)
        .orderBy(prices.createdAt)
        .limit(limit)
        .offset(offset),
      this.db
        .select({ count: sql<number>`count(*)` })
        .from(prices)
        .where(where),
    ]);
    return { rows: rows.map((r) => this.toModel(r)), total: Number(countRows[0]?.count ?? 0) };
  }

  async findByIds(ids: number[], ownerId?: number): Promise<Price[]> {
    if (ids.length === 0) return [];
    const rows = await this.db
      .select()
      .from(prices)
      .where(and(inArray(prices.id, ids), this.visible(ownerId)));
    return rows.map((r) => this.toModel(r));
  }

  /** Like `findByIds`, but **including soft-deleted prices**: charge history keeps showing the price it was made on. */
  async findByIdsIncludingDeleted(ids: number[]): Promise<Price[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.select().from(prices).where(inArray(prices.id, ids));
    return rows.map((r) => this.toModel(r));
  }

  /** Non-deleted prices of a product. */
  async findByProductId(productId: number): Promise<Price[]> {
    const rows = await this.db.select().from(prices)
      .where(and(eq(prices.productId, productId), isNull(prices.deletedAt)))
      .orderBy(prices.createdAt);
    return rows.map((r) => this.toModel(r));
  }

  /** Non-deleted prices of a product. */
  async countByProductId(productId: number): Promise<number> {
    const rows = await this.db.select({ count: sql<number>`count(*)` }).from(prices)
      .where(and(eq(prices.productId, productId), isNull(prices.deletedAt)));
    return Number(rows[0]?.count ?? 0);
  }

  async searchByCurrencyCode(query: string, limit: number, ownerId?: number): Promise<Price[]> {
    const rows = await this.db
      .select()
      .from(prices)
      .where(and(this.visible(ownerId), like(prices.currencyCode, `%${query}%`)))
      .orderBy(prices.createdAt)
      .limit(limit);
    return rows.map((r) => this.toModel(r));
  }

  async create(data: typeof prices.$inferInsert): Promise<Price> {
    const result = await this.db.insert(prices).values(data);
    const created = await this.findById(result[0].insertId);
    if (!created) throw new Error('Failed to retrieve created price');
    return created;
  }

  async update(id: number, data: Partial<typeof prices.$inferInsert>, ownerId?: number): Promise<Price | null> {
    await this.db.update(prices).set(data).where(this.owned(id, ownerId));
    return this.findById(id, ownerId);
  }

  async softDelete(id: number, ownerId?: number): Promise<void> {
    await this.db.update(prices)
      .set({ deletedAt: new Date() })
      .where(this.owned(id, ownerId));
  }

  /** Soft-delete filter, plus `owner_id = ownerId` when an owner is passed. */
  private visible(ownerId?: number) {
    return ownerId === undefined
      ? isNull(prices.deletedAt)
      : and(isNull(prices.deletedAt), eq(prices.ownerId, ownerId));
  }

  private owned(id: number, ownerId?: number) {
    return ownerId === undefined
      ? eq(prices.id, id)
      : and(eq(prices.id, id), eq(prices.ownerId, ownerId));
  }

  private toModel(row: typeof prices.$inferSelect): Price {
    return new Price({
      id: row.id,
      productId: row.productId,
      providerId: row.providerId,
      oldPrice: row.oldPrice,
      pricingType: row.pricingType,
      currentPrice: row.currentPrice,
      expiresAt: row.expiresAt,
      countdownSeconds: row.countdownSeconds,
      regularPrice: row.regularPrice,
      currencyCode: row.currencyCode,
      currencySymbol: row.currencySymbol,
      billingInterval: row.billingInterval,
      billingIntervalCount: row.billingIntervalCount,
      trialDays: row.trialDays,
      ownerId: row.ownerId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }
}
