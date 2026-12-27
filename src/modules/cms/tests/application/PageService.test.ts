import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { jwtUser } from '../../../../shared/tests/support/users';
import {
  NotFoundException,
  ConflictException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { PageService } from '../../application/services/PageService';
import { Page } from '../../domain/models/Page';
import type { PageStore } from '../../infrastructure/stores/PageStore';
import type { JwtUser } from '../../../../shared/auth/JwtUser';

function makePage(overrides: Partial<{
  id: number;
  slug: string;
  title: string;
  content: string;
  published: boolean;
  authorId: number;
  createdAt: Date;
  updatedAt: Date;
}> = {}): Page {
  return new Page({
    id: 1,
    slug: 'my-page',
    title: 'My Page',
    content: 'Some content',
    published: false,
    authorId: 42,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
    ...overrides,
  });
}

const owner: JwtUser = jwtUser(42, { email: 'owner@example.com', role: 'user' });
const otherUser: JwtUser = jwtUser(99, { email: 'other@example.com', role: 'user' });
const admin: JwtUser = jwtUser(1, { email: 'admin@example.com', role: 'admin' });

/** Minimal in-memory fake so PageService's business rules can be tested without a database. */
class FakePageStore {
  pages: Page[] = [];
  createCalledWith: unknown = null;

  async findAll(): Promise<Page[]> {
    return this.pages;
  }

  async findById(id: number): Promise<Page | null> {
    return this.pages.find((p) => p.id === id) ?? null;
  }

  async findBySlug(slug: string): Promise<Page | null> {
    return this.pages.find((p) => p.slug.toString() === slug) ?? null;
  }

  async findPaginated(offset: number, limit: number): Promise<{ rows: Page[]; total: number }> {
    return { rows: this.pages.slice(offset, offset + limit), total: this.pages.length };
  }

  async searchByTitle(query: string): Promise<Page[]> {
    return this.pages.filter((p) => p.title.includes(query));
  }

  async create(data: { slug: string; title: string; content: string; published: boolean; authorId: number }): Promise<Page> {
    this.createCalledWith = data;
    const created = makePage({ id: this.pages.length + 1, ...data });
    this.pages.push(created);
    return created;
  }

  async update(id: number, data: Partial<{ title: string; content: string; published: boolean }>): Promise<Page | null> {
    const existing = await this.findById(id);
    if (!existing) return null;
    const updated = makePage({
      id: existing.id,
      slug: existing.slug.toString(),
      title: data.title ?? existing.title,
      content: data.content ?? existing.content,
      published: data.published ?? existing.published,
      authorId: existing.authorId,
      createdAt: existing.createdAt,
    });
    this.pages = this.pages.map((p) => (p.id === id ? updated : p));
    return updated;
  }

  async softDelete(id: number): Promise<void> {
    this.pages = this.pages.filter((p) => p.id !== id);
  }
}

describe('PageService', () => {
  let store: FakePageStore;
  let service: PageService;

  beforeEach(() => {
    store = new FakePageStore();
    service = new PageService(store as unknown as PageStore);
  });

  describe('create', () => {
    it('derives the slug from the title', async () => {
      const page = await service.create({
        title: 'Hello World',
        content: 'Body',
        authorId: owner.sub,
      });
      assert.equal(page.slug.toString(), 'hello-world');
    });

    it('throws BadRequestException when the title cannot produce a valid slug', async () => {
      await assert.rejects(
        () => service.create({ title: '!!', content: 'Body', authorId: owner.sub }),
        BadRequestException,
      );
    });

    it('throws ConflictException when a page with the same slug already exists', async () => {
      await service.create({ title: 'Hello World', content: 'Body', authorId: owner.sub });
      await assert.rejects(
        () => service.create({ title: 'Hello World', content: 'Other body', authorId: owner.sub }),
        ConflictException,
      );
    });
  });

  describe('findById / findBySlug', () => {
    it('throws NotFoundException when no page matches', async () => {
      await assert.rejects(() => service.findById(999), NotFoundException);
      await assert.rejects(() => service.findBySlug('missing'), NotFoundException);
    });

    it('returns the page when found', async () => {
      store.pages.push(makePage({ id: 5, slug: 'found' }));
      assert.equal((await service.findById(5)).id, 5);
      assert.equal((await service.findBySlug('found')).id, 5);
    });
  });

  describe('findEditable', () => {
    beforeEach(() => {
      store.pages.push(makePage({ id: 5, authorId: owner.sub }));
    });

    it('allows the owner', async () => {
      const page = await service.findEditable(5, owner);
      assert.equal(page.id, 5);
    });

    it('allows an admin', async () => {
      const page = await service.findEditable(5, admin);
      assert.equal(page.id, 5);
    });

    it('throws ForbiddenException for any other user', async () => {
      await assert.rejects(() => service.findEditable(5, otherUser), ForbiddenException);
    });
  });

  describe('update', () => {
    beforeEach(() => {
      store.pages.push(makePage({ id: 5, authorId: owner.sub, title: 'Old Title' }));
    });

    it('cleans the HTML, and refuses content with nothing left', async () => {
      const updated = await service.update(5, { content: '<p onclick="x()">a</p><script>x()</script>' }, owner);
      assert.equal(updated.content, '<p>a</p>');
      await assert.rejects(() => service.update(5, { content: '<script>x()</script>' }, owner), BadRequestException);
      await assert.rejects(() => service.create({ title: 'Only a script', content: '<script>x()</script>', authorId: owner.sub }), BadRequestException);
    });

    it('updates the page for the owner', async () => {
      const updated = await service.update(5, { title: 'New Title' }, owner);
      assert.equal(updated.title, 'New Title');
    });

    it('throws ForbiddenException for a non-owner, non-admin user', async () => {
      await assert.rejects(() => service.update(5, { title: 'New Title' }, otherUser), ForbiddenException);
    });
  });

  describe('delete', () => {
    beforeEach(() => {
      store.pages.push(makePage({ id: 5, authorId: owner.sub }));
    });

    it('removes the page for the owner', async () => {
      await service.delete(5, owner);
      assert.equal(await store.findById(5), null);
    });

    it('throws ForbiddenException for a non-owner, non-admin user', async () => {
      await assert.rejects(() => service.delete(5, otherUser), ForbiddenException);
    });
  });

  describe('listPaginated', () => {
    beforeEach(() => {
      for (let i = 1; i <= 25; i++) {
        store.pages.push(makePage({ id: i, slug: `page-${i}` }));
      }
    });

    it('returns the requested page with correct pagination metadata', async () => {
      const result = await service.listPaginated(2);
      assert.equal(result.page, 2);
      assert.equal(result.pageSize, 10);
      assert.equal(result.total, 25);
      assert.equal(result.totalPages, 3);
      assert.equal(result.items.length, 10);
    });

    it('clamps a page number below 1 to page 1', async () => {
      const result = await service.listPaginated(0);
      assert.equal(result.page, 1);
    });
  });
});
