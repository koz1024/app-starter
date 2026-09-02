import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, like, sql } from 'drizzle-orm';
import { APP_DB } from '../../../../shared/persistence/PersistenceModule';
import type { AppDb } from '../../../../shared/persistence/db';
import { __table__ } from '../schemas/__table__';
import { __Model__ } from '../../domain/models/__Model__';

@Injectable()
export class __Model__Store {
  constructor(@Inject(APP_DB) private readonly db: AppDb) {}

  async findAll(): Promise<__Model__[]> {
    const rows = await this.db
      .select()
      .from(__table__)
      .where(isNull(__table__.deletedAt))
      .orderBy(__table__.createdAt);
    return rows.map((r) => this.toModel(r));
  }

  async findById(id: number): Promise<__Model__ | null> {
    const rows = await this.db.select().from(__table__)
      .where(and(eq(__table__.id, id), isNull(__table__.deletedAt))).limit(1);
    return rows[0] ? this.toModel(rows[0]) : null;
  }

  async findPaginated(offset: number, limit: number): Promise<{ rows: __Model__[]; total: number }> {
    const [rows, countRows] = await Promise.all([
      this.db
        .select()
        .from(__table__)
        .where(isNull(__table__.deletedAt))
        .orderBy(__table__.createdAt)
        .limit(limit)
        .offset(offset),
      this.db
        .select({ count: sql<number>`count(*)` })
        .from(__table__)
        .where(isNull(__table__.deletedAt)),
    ]);
    return { rows: rows.map((r) => this.toModel(r)), total: Number(countRows[0]?.count ?? 0) };
  }

  async searchByName(query: string, limit: number): Promise<__Model__[]> {
    const rows = await this.db
      .select()
      .from(__table__)
      .where(and(isNull(__table__.deletedAt), like(__table__.name, `%${query}%`)))
      .orderBy(__table__.createdAt)
      .limit(limit);
    return rows.map((r) => this.toModel(r));
  }

  async create(data: typeof __table__.$inferInsert): Promise<__Model__> {
    const result = await this.db.insert(__table__).values(data);
    const created = await this.findById(result[0].insertId);
    if (!created) throw new Error('Failed to retrieve created __model__');
    return created;
  }

  async update(id: number, data: Partial<typeof __table__.$inferInsert>): Promise<__Model__ | null> {
    await this.db.update(__table__).set(data).where(eq(__table__.id, id));
    return this.findById(id);
  }

  async softDelete(id: number): Promise<void> {
    await this.db.update(__table__)
      .set({ deletedAt: new Date() })
      .where(eq(__table__.id, id));
  }

  private toModel(row: typeof __table__.$inferSelect): __Model__ {
    return new __Model__({
      id: row.id,
      name: row.name,
      ownerId: row.ownerId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }
}
