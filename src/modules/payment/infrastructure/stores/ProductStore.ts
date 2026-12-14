import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, like, sql } from 'drizzle-orm';
import { APP_DB } from '../../../../shared/persistence/PersistenceModule';
import type { AppDb } from '../../../../shared/persistence/db';
import { products } from '../schemas/products';
import { Product } from '../../domain/models/Product';

@Injectable()
export class ProductStore {
  constructor(@Inject(APP_DB) private readonly db: AppDb) {}

  async findAll(ownerId?: number): Promise<Product[]> {
    const rows = await this.db
      .select()
      .from(products)
      .where(this.visible(ownerId))
      .orderBy(products.createdAt);
    return rows.map((r) => this.toModel(r));
  }

  async findById(id: number, ownerId?: number): Promise<Product | null> {
    const rows = await this.db.select().from(products)
      .where(and(eq(products.id, id), this.visible(ownerId))).limit(1);
    return rows[0] ? this.toModel(rows[0]) : null;
  }

  async findPaginated(offset: number, limit: number, ownerId?: number): Promise<{ rows: Product[]; total: number }> {
    const where = this.visible(ownerId);
    const [rows, countRows] = await Promise.all([
      this.db
        .select()
        .from(products)
        .where(where)
        .orderBy(products.createdAt)
        .limit(limit)
        .offset(offset),
      this.db
        .select({ count: sql<number>`count(*)` })
        .from(products)
        .where(where),
    ]);
    return { rows: rows.map((r) => this.toModel(r)), total: Number(countRows[0]?.count ?? 0) };
  }

  async searchByName(query: string, limit: number, ownerId?: number): Promise<Product[]> {
    const where = ownerId === undefined
      ? and(isNull(products.deletedAt), like(products.name, `%${query}%`))
      : and(isNull(products.deletedAt), like(products.name, `%${query}%`), eq(products.ownerId, ownerId));
    const rows = await this.db
      .select()
      .from(products)
      .where(where)
      .orderBy(products.createdAt)
      .limit(limit);
    return rows.map((r) => this.toModel(r));
  }

  async findByIds(ids: number[], ownerId?: number): Promise<Product[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.select().from(products)
      .where(and(inArray(products.id, ids), this.visible(ownerId)));
    return rows.map((r) => this.toModel(r));
  }

  /** Non-deleted products only. */
  async findByOwnerAndKey(ownerId: number, key: string): Promise<Product | null> {
    const rows = await this.db.select().from(products)
      .where(and(eq(products.ownerId, ownerId), eq(products.key, key), isNull(products.deletedAt)))
      .limit(1);
    return rows[0] ? this.toModel(rows[0]) : null;
  }

  async create(data: typeof products.$inferInsert): Promise<Product> {
    const result = await this.db.insert(products).values(data);
    const created = await this.findById(result[0].insertId);
    if (!created) throw new Error('Failed to retrieve created product');
    return created;
  }

  async update(id: number, data: Partial<typeof products.$inferInsert>, ownerId?: number): Promise<Product | null> {
    await this.db.update(products).set(data).where(this.owned(id, ownerId));
    return this.findById(id, ownerId);
  }

  async softDelete(id: number, ownerId?: number): Promise<void> {
    await this.db.update(products)
      .set({ deletedAt: new Date(), ownerKey: null })
      .where(this.owned(id, ownerId));
  }

  /** Soft-delete filter, plus `owner_id = ownerId` when an owner is passed. */
  private visible(ownerId?: number) {
    return ownerId === undefined
      ? isNull(products.deletedAt)
      : and(isNull(products.deletedAt), eq(products.ownerId, ownerId));
  }

  private owned(id: number, ownerId?: number) {
    return ownerId === undefined
      ? eq(products.id, id)
      : and(eq(products.id, id), eq(products.ownerId, ownerId));
  }

  private toModel(row: typeof products.$inferSelect): Product {
    return new Product({
      id: row.id,
      key: row.key,
      name: row.name,
      description: row.description,
      ownerKey: row.ownerKey,
      ownerId: row.ownerId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }
}
