import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, like, sql } from 'drizzle-orm';
import { APP_DB } from '../../../../shared/persistence/PersistenceModule';
import type { AppDb } from '../../../../shared/persistence/db';
import { integrations } from '../schemas/integrations';
import { Integration } from '../../domain/models/Integration';

@Injectable()
export class IntegrationStore {
  constructor(@Inject(APP_DB) private readonly db: AppDb) {}

  async findAll(ownerId?: number): Promise<Integration[]> {
    const rows = await this.db
      .select()
      .from(integrations)
      .where(this.visible(ownerId))
      .orderBy(integrations.createdAt);
    return rows.map((r) => this.toModel(r));
  }

  async findById(id: number, ownerId?: number): Promise<Integration | null> {
    const rows = await this.db.select().from(integrations)
      .where(and(eq(integrations.id, id), this.visible(ownerId))).limit(1);
    return rows[0] ? this.toModel(rows[0]) : null;
  }

  async findPaginated(offset: number, limit: number, ownerId?: number): Promise<{ rows: Integration[]; total: number }> {
    const where = this.visible(ownerId);
    const [rows, countRows] = await Promise.all([
      this.db
        .select()
        .from(integrations)
        .where(where)
        .orderBy(integrations.createdAt)
        .limit(limit)
        .offset(offset),
      this.db
        .select({ count: sql<number>`count(*)` })
        .from(integrations)
        .where(where),
    ]);
    return { rows: rows.map((r) => this.toModel(r)), total: Number(countRows[0]?.count ?? 0) };
  }

  async searchByName(query: string, limit: number, ownerId?: number): Promise<Integration[]> {
    const where = ownerId === undefined
      ? and(isNull(integrations.deletedAt), like(integrations.name, `%${query}%`))
      : and(isNull(integrations.deletedAt), like(integrations.name, `%${query}%`), eq(integrations.ownerId, ownerId));
    const rows = await this.db
      .select()
      .from(integrations)
      .where(where)
      .orderBy(integrations.createdAt)
      .limit(limit);
    return rows.map((r) => this.toModel(r));
  }

  async create(data: typeof integrations.$inferInsert): Promise<Integration> {
    const result = await this.db.insert(integrations).values(data);
    const created = await this.findById(result[0].insertId);
    if (!created) throw new Error('Failed to retrieve created integration');
    return created;
  }

  async update(id: number, data: Partial<typeof integrations.$inferInsert>, ownerId?: number): Promise<Integration | null> {
    await this.db.update(integrations).set(data).where(this.owned(id, ownerId));
    return this.findById(id, ownerId);
  }

  async softDelete(id: number, ownerId?: number): Promise<void> {
    await this.db.update(integrations)
      .set({ deletedAt: new Date() })
      .where(this.owned(id, ownerId));
  }

  /** Soft-delete filter, plus `owner_id = ownerId` when an owner is passed. */
  private visible(ownerId?: number) {
    return ownerId === undefined
      ? isNull(integrations.deletedAt)
      : and(isNull(integrations.deletedAt), eq(integrations.ownerId, ownerId));
  }

  private owned(id: number, ownerId?: number) {
    return ownerId === undefined
      ? eq(integrations.id, id)
      : and(eq(integrations.id, id), eq(integrations.ownerId, ownerId));
  }

  private toModel(row: typeof integrations.$inferSelect): Integration {
    return new Integration({
      id: row.id,
      name: row.name,
      type: row.type,
      settings: row.settings,
      secret: row.secret,
      secretHint: row.secretHint,
      ownerId: row.ownerId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }
}
