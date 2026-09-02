import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, like, sql } from 'drizzle-orm';
import { APP_DB } from '../../../../shared/persistence/PersistenceModule';
import type { AppDb } from '../../../../shared/persistence/db';
import { pages } from '../schemas/pages';
import { Page } from '../../domain/models/Page';

@Injectable()
export class PageStore {
  constructor(@Inject(APP_DB) private readonly db: AppDb) {}

  async findAll(): Promise<Page[]> {
    const rows = await this.db
      .select()
      .from(pages)
      .where(isNull(pages.deletedAt))
      .orderBy(pages.createdAt);
    return rows.map((r) => this.toModel(r));
  }

  async findById(id: number): Promise<Page | null> {
    const rows = await this.db.select().from(pages)
      .where(and(eq(pages.id, id), isNull(pages.deletedAt))).limit(1);
    return rows[0] ? this.toModel(rows[0]) : null;
  }

  async findBySlug(slug: string): Promise<Page | null> {
    const rows = await this.db.select().from(pages)
      .where(and(eq(pages.slug, slug), isNull(pages.deletedAt))).limit(1);
    return rows[0] ? this.toModel(rows[0]) : null;
  }

  async findPaginated(offset: number, limit: number): Promise<{ rows: Page[]; total: number }> {
    const [rows, countRows] = await Promise.all([
      this.db
        .select()
        .from(pages)
        .where(isNull(pages.deletedAt))
        .orderBy(pages.createdAt)
        .limit(limit)
        .offset(offset),
      this.db
        .select({ count: sql<number>`count(*)` })
        .from(pages)
        .where(isNull(pages.deletedAt)),
    ]);
    return { rows: rows.map((r) => this.toModel(r)), total: Number(countRows[0]?.count ?? 0) };
  }

  async searchByTitle(query: string, limit: number): Promise<Page[]> {
    const rows = await this.db
      .select()
      .from(pages)
      .where(and(isNull(pages.deletedAt), like(pages.title, `%${query}%`)))
      .orderBy(pages.createdAt)
      .limit(limit);
    return rows.map((r) => this.toModel(r));
  }

  async create(data: typeof pages.$inferInsert): Promise<Page> {
    const result = await this.db.insert(pages).values(data);
    const created = await this.findById(result[0].insertId);
    if (!created) throw new Error('Failed to retrieve created page');
    return created;
  }

  async update(id: number, data: Partial<typeof pages.$inferInsert>): Promise<Page | null> {
    await this.db.update(pages).set(data).where(eq(pages.id, id));
    return this.findById(id);
  }

  async softDelete(id: number): Promise<void> {
    // `slug` has a DB-level UNIQUE constraint that isn't aware of
    // deletedAt, so a soft-deleted row would otherwise keep its slug
    // permanently reserved and block a new page from ever reusing it.
    // Retiring the slug alongside the soft delete frees it up.
    await this.db.update(pages)
      .set({ deletedAt: new Date(), slug: sql`concat(${pages.slug}, '__deleted-', ${id})` })
      .where(eq(pages.id, id));
  }

  private toModel(row: typeof pages.$inferSelect): Page {
    return new Page({
      id: row.id,
      slug: row.slug,
      title: row.title,
      content: row.content,
      published: row.published,
      authorId: row.authorId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }
}
