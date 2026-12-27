import { domainEvent } from '../../../../shared/events/EventBus';

export const BOOKMARK_DELETED = 'bookmark.deleted';

export interface BookmarkDeletedPayload {
  bookmarkId: number;
  ownerId: number;
}

export const bookmarkDeleted = (payload: BookmarkDeletedPayload) => domainEvent(BOOKMARK_DELETED, payload);
export type BookmarkDeleted = ReturnType<typeof bookmarkDeleted>;
