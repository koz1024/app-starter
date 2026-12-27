import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { RecordingEventBus } from '../../../../shared/events/tests/RecordingEventBus';
import { BOOKMARK_DELETED, type BookmarkDeleted } from '../../application/events/BookmarkEvents';
import { BookmarkQuery } from '../../application/queries/BookmarkQuery';
import { BookmarkService } from '../../application/services/BookmarkService';
import type { BookmarkStore } from '../../infrastructure/stores/BookmarkStore';
import { FakeBookmarkStore, FIXTURE_OWNER_ID as OWNER, makeBookmark } from '../fixtures/Bookmark.generated';

const STRANGER = 99;

describe('BookmarkService', () => {
  let store: FakeBookmarkStore;
  let bus: RecordingEventBus;
  let service: BookmarkService;

  beforeEach(() => {
    store = new FakeBookmarkStore();
    bus = new RecordingEventBus();
    service = new BookmarkService(store as unknown as BookmarkStore, bus);
  });

  it('creates a bookmark for the owner, through the rules of the model', async () => {
    const created = await service.create({ title: ' Docs ', url: 'https://example.com', ownerId: OWNER });
    assert.equal(created.title, 'Docs');
    assert.equal(created.ownerId, OWNER);
  });

  it('answers a broken rule with a 400, not a 500', async () => {
    await assert.rejects(service.create({ title: 'x', url: 'ftp://example.com', ownerId: OWNER }), BadRequestException);
    store.bookmarks.push(makeBookmark({ id: 5 }));
    await assert.rejects(service.update(5, { title: '  ' }), BadRequestException);
  });

  it('updates only the given fields, and clears one with null', async () => {
    store.bookmarks.push(makeBookmark({ id: 5, title: 'Old', description: 'x' }));
    const renamed = await service.update(5, { title: 'New' }, OWNER);
    assert.deepEqual([renamed.title, renamed.description], ['New', 'x']);
    assert.equal((await service.update(5, { description: null }, OWNER)).description, null);
  });

  it("hides another owner's bookmark behind a 404 on every call that takes an id", async () => {
    store.bookmarks.push(makeBookmark({ id: 5 }));
    await assert.rejects(service.findById(5, STRANGER), NotFoundException);
    await assert.rejects(service.update(5, { title: 'x' }, STRANGER), NotFoundException);
    await assert.rejects(service.delete(5, STRANGER), NotFoundException);
    assert.equal(store.bookmarks.length, 1);
    assert.deepEqual(bus.published, []);
  });

  it('announces a delete with the owner of the row, also when an admin does it', async () => {
    store.bookmarks.push(makeBookmark({ id: 5 }));
    await service.delete(5);
    assert.deepEqual(store.bookmarks, []);
    assert.deepEqual(bus.ofType<BookmarkDeleted>(BOOKMARK_DELETED).map((e) => e.payload), [{ bookmarkId: 5, ownerId: OWNER }]);
  });

  it('pages and searches within the owner', async () => {
    for (let id = 1; id <= 25; id++) store.bookmarks.push(makeBookmark({ id, title: `Link ${id}`, ownerId: id <= 12 ? OWNER : STRANGER }));
    const second = await service.listPaginated(2, OWNER);
    assert.deepEqual([second.items.length, second.total, second.totalPages], [2, 12, 2]);
    assert.equal((await service.listPaginated(1)).total, 25);
    assert.equal((await service.listPaginated(Number.NaN, OWNER)).page, 1);
    assert.deepEqual((await service.search('link 1', OWNER)).map((b) => b.id), [1, 10, 11, 12]);
    assert.deepEqual(await service.search('  ', OWNER), []);
  });
});

describe('BookmarkQuery', () => {
  it('gives other modules plain data, and null for a miss', async () => {
    const store = new FakeBookmarkStore();
    store.bookmarks.push(makeBookmark({ id: 5 }));
    const query = new BookmarkQuery(store as unknown as BookmarkStore);
    assert.equal((await query.findById(5, OWNER))?.url, 'https://example.com/');
    assert.equal(await query.findById(5, STRANGER), null);
  });
});
