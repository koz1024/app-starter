import { Injectable, NotFoundException } from '@nestjs/common';
import { asBadRequest } from '../../../../shared/errors/domainErrors';
import { EventBus } from '../../../../shared/events/EventBus';
import { Bookmark } from '../../domain/models/Bookmark';
import { BookmarkStore } from '../../infrastructure/stores/BookmarkStore';
import type { CreateBookmarkDto, UpdateBookmarkDto } from '../dto/Bookmark.generated';
import { bookmarkDeleted } from '../events/BookmarkEvents';

export interface BookmarkPage {
  items: Bookmark[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** `ownerId` limits a call to that owner's rows; leave it out for unscoped access (an admin). */
@Injectable()
export class BookmarkService {
  private static readonly PAGE_SIZE = 10;
  private static readonly SEARCH_LIMIT = 20;

  constructor(
    private readonly bookmarkStore: BookmarkStore,
    private readonly eventBus: EventBus,
  ) {}

  async listPaginated(page: number, ownerId?: number): Promise<BookmarkPage> {
    const pageSize = BookmarkService.PAGE_SIZE;
    const pageNum = Math.max(1, Math.trunc(page) || 1);
    const { rows, total } = await this.bookmarkStore.findPaginated((pageNum - 1) * pageSize, pageSize, ownerId);
    return { items: rows, page: pageNum, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  async search(query: string, ownerId?: number): Promise<Bookmark[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    return this.bookmarkStore.searchByTitle(trimmed, BookmarkService.SEARCH_LIMIT, ownerId);
  }

  async findById(id: number, ownerId?: number): Promise<Bookmark> {
    const bookmark = await this.bookmarkStore.findById(id, ownerId);
    if (!bookmark) throw new NotFoundException(`Bookmark #${id} not found`);
    return bookmark;
  }

  async create(dto: CreateBookmarkDto): Promise<Bookmark> {
    // The model throws plain Errors; without asBadRequest they would answer 500.
    const data = asBadRequest(() => Bookmark.prepare(dto));
    return this.bookmarkStore.create({ ...data, ownerId: dto.ownerId });
  }

  async update(id: number, dto: UpdateBookmarkDto, ownerId?: number): Promise<Bookmark> {
    const existing = await this.findById(id, ownerId);
    const updated = asBadRequest(() => existing.withUpdates(dto));
    const saved = await this.bookmarkStore.update(id, {
      title: updated.title,
      url: updated.url.toString(),
      description: updated.description,
      pinned: updated.pinned,
    }, ownerId);
    if (!saved) throw new NotFoundException(`Bookmark #${id} not found`);
    return saved;
  }

  async delete(id: number, ownerId?: number): Promise<void> {
    const existing = await this.findById(id, ownerId);
    await this.bookmarkStore.softDelete(id, ownerId);
    // After the write. The payload has the row's owner, who may not be the caller.
    await this.eventBus.publish(bookmarkDeleted({ bookmarkId: id, ownerId: existing.ownerId }));
  }
}
