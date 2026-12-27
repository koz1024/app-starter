import { Injectable } from '@nestjs/common';
import type { Bookmark } from '../../domain/models/Bookmark';
import { BookmarkStore } from '../../infrastructure/stores/BookmarkStore';

/** What other modules see: plain data, never the model. */
export type BookmarkView = ReturnType<Bookmark['toJSON']>;

/** Read access for other modules, exported through `public.ts`. */
@Injectable()
export class BookmarkQuery {
  constructor(private readonly bookmarkStore: BookmarkStore) {}

  /** Null, not a 404: only the caller knows what a missing bookmark means to it. */
  async findById(id: number, ownerId?: number): Promise<BookmarkView | null> {
    const bookmark = await this.bookmarkStore.findById(id, ownerId);
    return bookmark?.toJSON() ?? null;
  }
}
