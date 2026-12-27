import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, like, sql } from 'drizzle-orm';
import type { AppDb } from '../../../../shared/persistence/db';
import { APP_DB } from '../../../../shared/persistence/PersistenceModule';
import type { Bookmark } from '../../domain/models/Bookmark';
import { bookmarks, type NewBookmarkRow } from '../schemas/bookmarks.generated';
import { toBookmark } from './Bookmark.generated';

@Injectable()
export class BookmarkStore {
  constructor(@Inject(APP_DB) private readonly db: AppDb) {}

  async findById(id: number, ownerId?: number): Promise<Bookmark | null> {
    const rows = await this.db.select().from(bookmarks).where(this.visible(ownerId, eq(bookmarks.id, id))).limit(1);
    return rows[0] ? toBookmark(rows[0]) : null;
  }

  async findPaginated(offset: number, limit: number, ownerId?: number): Promise<{ rows: Bookmark[]; total: number }> {
    const where = this.visible(ownerId);
    const [rows, count] = await Promise.all([
      // By id, not createdAt: timestamps have whole seconds, and a tie would shuffle rows between pages.
      this.db.select().from(bookmarks).where(where).orderBy(desc(bookmarks.id)).limit(limit).offset(offset),
      this.db.select({ total: sql<number>`count(*)` }).from(bookmarks).where(where),
    ]);
    return { rows: rows.map(toBookmark), total: Number(count[0]?.total ?? 0) };
  }

  async searchByTitle(query: string, limit: number, ownerId?: number): Promise<Bookmark[]> {
    const rows = await this.db.select().from(bookmarks)
      .where(this.visible(ownerId, like(bookmarks.title, `%${query}%`)))
      .orderBy(desc(bookmarks.id))
      .limit(limit);
    return rows.map(toBookmark);
  }

  async create(data: NewBookmarkRow): Promise<Bookmark> {
    const [result] = await this.db.insert(bookmarks).values(data);
    const created = await this.findById(result.insertId);
    if (!created) throw new Error('Failed to read back the created bookmark');
    return created;
  }

  async update(id: number, data: Partial<NewBookmarkRow>, ownerId?: number): Promise<Bookmark | null> {
    await this.db.update(bookmarks).set(data).where(this.visible(ownerId, eq(bookmarks.id, id)));
    return this.findById(id, ownerId);
  }

  async softDelete(id: number, ownerId?: number): Promise<void> {
    await this.db.update(bookmarks).set({ deletedAt: new Date() }).where(this.visible(ownerId, eq(bookmarks.id, id)));
  }

  /** Every query goes through this: not deleted and, when an owner is given, theirs. */
  private visible(ownerId: number | undefined, condition?: ReturnType<typeof eq>) {
    return and(
      isNull(bookmarks.deletedAt),
      ownerId === undefined ? undefined : eq(bookmarks.ownerId, ownerId),
      condition,
    );
  }
}
