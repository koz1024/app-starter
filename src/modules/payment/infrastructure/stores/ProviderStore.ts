import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, like, sql } from 'drizzle-orm';
import { APP_DB } from '../../../../shared/persistence/PersistenceModule';
import type { AppDb } from '../../../../shared/persistence/db';
import { payment_providers } from '../schemas/payment_providers.generated';
import type { Provider } from '../../domain/models/Provider';
import { toProvider } from './Provider.generated';

@Injectable()
export class ProviderStore {
  constructor(@Inject(APP_DB) private readonly db: AppDb) {}

  async findAll(ownerId?: number): Promise<Provider[]> {
    const rows = await this.db
      .select()
      .from(payment_providers)
      .where(this.visible(ownerId))
      .orderBy(payment_providers.createdAt);
    return rows.map(toProvider);
  }

  async findById(id: number, ownerId?: number): Promise<Provider | null> {
    const rows = await this.db.select().from(payment_providers)
      .where(and(eq(payment_providers.id, id), this.visible(ownerId))).limit(1);
    return rows[0] ? toProvider(rows[0]) : null;
  }

  async findPaginated(offset: number, limit: number, ownerId?: number): Promise<{ rows: Provider[]; total: number }> {
    const where = this.visible(ownerId);
    const [rows, countRows] = await Promise.all([
      this.db
        .select()
        .from(payment_providers)
        .where(where)
        .orderBy(payment_providers.createdAt)
        .limit(limit)
        .offset(offset),
      this.db
        .select({ count: sql<number>`count(*)` })
        .from(payment_providers)
        .where(where),
    ]);
    return { rows: rows.map(toProvider), total: Number(countRows[0]?.count ?? 0) };
  }

  async searchByName(query: string, limit: number, ownerId?: number): Promise<Provider[]> {
    const where = ownerId === undefined
      ? and(isNull(payment_providers.deletedAt), like(payment_providers.name, `%${query}%`))
      : and(isNull(payment_providers.deletedAt), like(payment_providers.name, `%${query}%`), eq(payment_providers.ownerId, ownerId));
    const rows = await this.db
      .select()
      .from(payment_providers)
      .where(where)
      .orderBy(payment_providers.createdAt)
      .limit(limit);
    return rows.map(toProvider);
  }

  async create(data: typeof payment_providers.$inferInsert): Promise<Provider> {
    const result = await this.db.insert(payment_providers).values(data);
    const created = await this.findById(result[0].insertId);
    if (!created) throw new Error('Failed to retrieve created provider');
    return created;
  }

  async update(id: number, data: Partial<typeof payment_providers.$inferInsert>, ownerId?: number): Promise<Provider | null> {
    await this.db.update(payment_providers).set(data).where(this.owned(id, ownerId));
    return this.findById(id, ownerId);
  }

  async softDelete(id: number, ownerId?: number): Promise<void> {
    await this.db.update(payment_providers)
      .set({ deletedAt: new Date() })
      .where(this.owned(id, ownerId));
  }

  /** Soft-delete filter, plus `owner_id = ownerId` when an owner is passed. */
  private visible(ownerId?: number) {
    return ownerId === undefined
      ? isNull(payment_providers.deletedAt)
      : and(isNull(payment_providers.deletedAt), eq(payment_providers.ownerId, ownerId));
  }

  private owned(id: number, ownerId?: number) {
    return ownerId === undefined
      ? eq(payment_providers.id, id)
      : and(eq(payment_providers.id, id), eq(payment_providers.ownerId, ownerId));
  }
}
