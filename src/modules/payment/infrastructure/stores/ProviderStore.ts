import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, like, sql } from 'drizzle-orm';
import { APP_DB } from '../../../../shared/persistence/PersistenceModule';
import type { AppDb } from '../../../../shared/persistence/db';
import { providers } from '../schemas/providers';
import { Provider } from '../../domain/models/Provider';

@Injectable()
export class ProviderStore {
  constructor(@Inject(APP_DB) private readonly db: AppDb) {}

  async findAll(ownerId?: number): Promise<Provider[]> {
    const rows = await this.db
      .select()
      .from(providers)
      .where(this.visible(ownerId))
      .orderBy(providers.createdAt);
    return rows.map((r) => this.toModel(r));
  }

  async findById(id: number, ownerId?: number): Promise<Provider | null> {
    const rows = await this.db.select().from(providers)
      .where(and(eq(providers.id, id), this.visible(ownerId))).limit(1);
    return rows[0] ? this.toModel(rows[0]) : null;
  }

  async findPaginated(offset: number, limit: number, ownerId?: number): Promise<{ rows: Provider[]; total: number }> {
    const where = this.visible(ownerId);
    const [rows, countRows] = await Promise.all([
      this.db
        .select()
        .from(providers)
        .where(where)
        .orderBy(providers.createdAt)
        .limit(limit)
        .offset(offset),
      this.db
        .select({ count: sql<number>`count(*)` })
        .from(providers)
        .where(where),
    ]);
    return { rows: rows.map((r) => this.toModel(r)), total: Number(countRows[0]?.count ?? 0) };
  }

  async searchByName(query: string, limit: number, ownerId?: number): Promise<Provider[]> {
    const where = ownerId === undefined
      ? and(isNull(providers.deletedAt), like(providers.name, `%${query}%`))
      : and(isNull(providers.deletedAt), like(providers.name, `%${query}%`), eq(providers.ownerId, ownerId));
    const rows = await this.db
      .select()
      .from(providers)
      .where(where)
      .orderBy(providers.createdAt)
      .limit(limit);
    return rows.map((r) => this.toModel(r));
  }

  async create(data: typeof providers.$inferInsert): Promise<Provider> {
    const result = await this.db.insert(providers).values(data);
    const created = await this.findById(result[0].insertId);
    if (!created) throw new Error('Failed to retrieve created provider');
    return created;
  }

  async update(id: number, data: Partial<typeof providers.$inferInsert>, ownerId?: number): Promise<Provider | null> {
    await this.db.update(providers).set(data).where(this.owned(id, ownerId));
    return this.findById(id, ownerId);
  }

  async softDelete(id: number, ownerId?: number): Promise<void> {
    await this.db.update(providers)
      .set({ deletedAt: new Date() })
      .where(this.owned(id, ownerId));
  }

  /** Soft-delete filter, plus `owner_id = ownerId` when an owner is passed. */
  private visible(ownerId?: number) {
    return ownerId === undefined
      ? isNull(providers.deletedAt)
      : and(isNull(providers.deletedAt), eq(providers.ownerId, ownerId));
  }

  private owned(id: number, ownerId?: number) {
    return ownerId === undefined
      ? eq(providers.id, id)
      : and(eq(providers.id, id), eq(providers.ownerId, ownerId));
  }

  private toModel(row: typeof providers.$inferSelect): Provider {
    return new Provider({
      id: row.id,
      name: row.name,
      type: row.type,
      config: row.config,
      secret: row.secret,
      secretHint: row.secretHint,
      ownerId: row.ownerId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }
}
