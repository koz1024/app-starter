import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { NotFoundException } from '@nestjs/common';
import { __Model__Service } from '../../application/services/__Model__Service';
import { __Model__ } from '../../domain/models/__Model__';
import type { __Model__Store } from '../../infrastructure/stores/__Model__Store';
import type { JwtUser } from '../../../../shared/auth/JwtUser';

function make__Model__(overrides: Partial<{
  id: number;
  name: string;
  ownerId: number;
  createdAt: Date;
  updatedAt: Date;
}> = {}): __Model__ {
  return new __Model__({
    id: 1,
    name: 'My __Title__',
    ownerId: 42,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
    ...overrides,
  });
}

const owner: JwtUser = { sub: 42, email: 'owner@example.com', role: 'user' };
const otherUser: JwtUser = { sub: 99, email: 'other@example.com', role: 'user' };

/** Minimal in-memory fake so __Model__Service's business rules can be tested without a database. */
class Fake__Model__Store {
  __models__: __Model__[] = [];

  async findAll(ownerId?: number): Promise<__Model__[]> {
    return this.owned(ownerId);
  }

  async findById(id: number, ownerId?: number): Promise<__Model__ | null> {
    return this.owned(ownerId).find((m) => m.id === id) ?? null;
  }

  async findPaginated(offset: number, limit: number, ownerId?: number): Promise<{ rows: __Model__[]; total: number }> {
    const rows = this.owned(ownerId);
    return { rows: rows.slice(offset, offset + limit), total: rows.length };
  }

  async searchByName(query: string, _limit?: number, ownerId?: number): Promise<__Model__[]> {
    return this.owned(ownerId).filter((m) => m.name.includes(query));
  }

  async create(data: { name: string; ownerId: number }): Promise<__Model__> {
    const created = make__Model__({ id: this.__models__.length + 1, ...data });
    this.__models__.push(created);
    return created;
  }

  async update(id: number, data: Partial<{ name: string }>, ownerId?: number): Promise<__Model__ | null> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return null;
    const updated = make__Model__({
      id: existing.id,
      name: data.name ?? existing.name,
      ownerId: existing.ownerId,
      createdAt: existing.createdAt,
    });
    this.__models__ = this.__models__.map((m) => (m.id === id ? updated : m));
    return updated;
  }

  async softDelete(id: number, ownerId?: number): Promise<void> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return;
    this.__models__ = this.__models__.filter((m) => m.id !== id);
  }

  private owned(ownerId?: number): __Model__[] {
    return ownerId === undefined ? this.__models__ : this.__models__.filter((m) => m.ownerId === ownerId);
  }
}

describe('__Model__Service', () => {
  let store: Fake__Model__Store;
  let service: __Model__Service;

  beforeEach(() => {
    store = new Fake__Model__Store();
    service = new __Model__Service(store as unknown as __Model__Store);
  });

  describe('create', () => {
    it('creates a __model__ owned by the given user', async () => {
      const __model__ = await service.create({ name: 'Hello World', ownerId: owner.sub });
      assert.equal(__model__.name, 'Hello World');
      assert.equal(__model__.ownerId, owner.sub);
    });
  });

  describe('findById', () => {
    it('throws NotFoundException when no __model__ matches', async () => {
      await assert.rejects(() => service.findById(999), NotFoundException);
    });

    it('returns the __model__ when found', async () => {
      store.__models__.push(make__Model__({ id: 5 }));
      assert.equal((await service.findById(5)).id, 5);
    });

    it('returns the __model__ when ownerId matches', async () => {
      store.__models__.push(make__Model__({ id: 5, ownerId: owner.sub }));
      assert.equal((await service.findById(5, owner.sub)).id, 5);
    });

    it('throws NotFoundException when ownerId does not match', async () => {
      store.__models__.push(make__Model__({ id: 5, ownerId: owner.sub }));
      await assert.rejects(() => service.findById(5, otherUser.sub), NotFoundException);
    });
  });

  describe('update', () => {
    beforeEach(() => {
      store.__models__.push(make__Model__({ id: 5, ownerId: owner.sub, name: 'Old Name' }));
    });

    it('updates the __model__ for the owner', async () => {
      const updated = await service.update(5, { name: 'New Name' }, owner.sub);
      assert.equal(updated.name, 'New Name');
    });

    it('throws NotFoundException when ownerId does not match', async () => {
      await assert.rejects(() => service.update(5, { name: 'New Name' }, otherUser.sub), NotFoundException);
    });
  });

  describe('delete', () => {
    beforeEach(() => {
      store.__models__.push(make__Model__({ id: 5, ownerId: owner.sub }));
    });

    it('removes the __model__ for the owner', async () => {
      await service.delete(5, owner.sub);
      assert.equal(await store.findById(5), null);
    });

    it('throws NotFoundException when ownerId does not match', async () => {
      await assert.rejects(() => service.delete(5, otherUser.sub), NotFoundException);
    });
  });

  describe('search', () => {
    beforeEach(() => {
      store.__models__.push(make__Model__({ id: 1, name: 'Matching Name', ownerId: owner.sub }));
      store.__models__.push(make__Model__({ id: 2, name: 'Matching Other', ownerId: otherUser.sub }));
      store.__models__.push(make__Model__({ id: 3, name: 'Other', ownerId: owner.sub }));
    });

    it('returns __models__ whose name matches the query', async () => {
      const results = await service.search('Matching');
      assert.equal(results.length, 2);
    });

    it('scopes results to ownerId when it is passed', async () => {
      const results = await service.search('Matching', owner.sub);
      assert.equal(results.length, 1);
      assert.equal(results[0].id, 1);
    });

    it('returns an empty array for a blank query', async () => {
      const results = await service.search('   ');
      assert.deepEqual(results, []);
    });
  });

  describe('listPaginated', () => {
    beforeEach(() => {
      for (let i = 1; i <= 25; i++) {
        store.__models__.push(make__Model__({ id: i, ownerId: i <= 12 ? owner.sub : otherUser.sub }));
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

    it('scopes results to ownerId when it is passed', async () => {
      const result = await service.listPaginated(1, owner.sub);
      assert.equal(result.total, 12);
      assert.equal(result.totalPages, 2);
      assert.ok(result.items.every((m) => m.ownerId === owner.sub));
    });

    it('clamps a page number below 1 to page 1', async () => {
      const result = await service.listPaginated(0);
      assert.equal(result.page, 1);
    });
  });
});
