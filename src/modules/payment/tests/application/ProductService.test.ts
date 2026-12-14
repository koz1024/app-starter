import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ProductService } from '../../application/services/ProductService';
import type { ProductStore } from '../../infrastructure/stores/ProductStore';
import type { PriceStore } from '../../infrastructure/stores/PriceStore';
import { FakePriceStore, FakeProductStore, FIXTURE_OWNER_ID, product } from '../fixtures/payment';
import { makePrice } from '../fixtures/Price.generated';

const OTHER_OWNER = 99;

describe('ProductService', () => {
  let products: FakeProductStore;
  let prices: FakePriceStore;
  let service: ProductService;
  beforeEach(() => {
    products = new FakeProductStore();
    prices = new FakePriceStore();
    service = new ProductService(products as unknown as ProductStore, prices as unknown as PriceStore);
  });

  const create = (key: string, extra: Record<string, unknown> = {}, ownerId = FIXTURE_OWNER_ID) =>
    service.create({ key, name: 'Pro plan', ownerId, ...extra });

  describe('create', () => {
    it('creates a product with its key, name and description', async () => {
      const created = await create('pro', { description: 'Everything' });
      assert.equal(created.key, 'pro');
      assert.equal(created.name, 'Pro plan');
      assert.equal(created.description, 'Everything');
    });

    it('turns a blank description into null', async () => {
      assert.equal((await create('pro', { description: '   ' })).description, null);
    });

    it('refuses a blank name with a 400', async () => {
      await assert.rejects(() => create('pro', { name: '   ' }), BadRequestException);
    });

    it('refuses a bad key with a 400 carrying the model message', async () => {
      await assert.rejects(
        () => create('1pro'),
        (e: Error) => e instanceof BadRequestException && /Key must start with a letter/.test(e.message),
      );
    });

    it('refuses a key the owner already uses with a 409', async () => {
      await create('pro');
      await assert.rejects(
        () => create('pro'),
        (e: Error) => e instanceof ConflictException && e.message === 'You already have a product with the key "pro"',
      );
    });

    it('lets another owner use the same key', async () => {
      await create('pro');
      const other = await create('pro', {}, OTHER_OWNER);
      assert.equal(other.ownerId, OTHER_OWNER);
    });

    it('ignores a key that only differs by surrounding spaces from a taken one', async () => {
      await create('pro');
      await assert.rejects(() => create(' pro '), ConflictException);
    });
  });

  describe('a race past the pre-check (unique index on ownerKey)', () => {
    const duplicate = () => Object.assign(new Error('Duplicate entry \'42:pro\' for key \'owner_key\''), { code: 'ER_DUP_ENTRY' });

    it('maps a duplicate-key error on create to the same 409', async () => {
      products.create = async () => { throw duplicate(); };
      await assert.rejects(
        () => create('pro'),
        (e: Error) => e instanceof ConflictException && e.message === 'You already have a product with the key "pro"',
      );
    });

    it('maps a duplicate-key error on update to the same 409', async () => {
      const first = await create('pro');
      products.update = async () => { throw duplicate(); };
      await assert.rejects(
        () => service.update(first.id, { key: 'plus' }, FIXTURE_OWNER_ID),
        (e: Error) => e instanceof ConflictException && e.message === 'You already have a product with the key "plus"',
      );
    });

    it('lets any other store error through', async () => {
      products.create = async () => { throw new Error('connection lost'); };
      await assert.rejects(() => create('pro'), /connection lost/);
    });

    it('hands the store the owner-and-key stand-in the unique index is on', async () => {
      const seen: unknown[] = [];
      const original = products.create.bind(products);
      products.create = async (data) => { seen.push((data as { ownerKey?: unknown }).ownerKey); return original(data); };
      await create('pro');
      assert.deepEqual(seen, [`${FIXTURE_OWNER_ID}:pro`]);
    });
  });

  describe('update', () => {
    it('renames the key, and the old key is free again', async () => {
      const first = await create('pro');
      await service.update(first.id, { key: 'plus' }, FIXTURE_OWNER_ID);
      assert.equal((await create('pro')).key, 'pro');
    });

    it('keeps its own key without a 409', async () => {
      const first = await create('pro');
      const saved = await service.update(first.id, { key: 'pro', name: 'Renamed' }, FIXTURE_OWNER_ID);
      assert.equal(saved.name, 'Renamed');
    });

    it('refuses a key another product of the owner has with a 409', async () => {
      await create('pro');
      const second = await create('plus');
      await assert.rejects(() => service.update(second.id, { key: 'pro' }, FIXTURE_OWNER_ID), ConflictException);
    });

    it('checks the key against the product owner when an admin edits it', async () => {
      await create('pro', {}, OTHER_OWNER);
      const mine = await create('plus');
      // An admin (no owner scope) editing my product: the other owner's "pro" is not a conflict.
      const saved = await service.update(mine.id, { key: 'pro' }, undefined);
      assert.equal(saved.key, 'pro');
    });

    it('clears the description with a blank one', async () => {
      const first = await create('pro', { description: 'text' });
      const saved = await service.update(first.id, { description: '' }, FIXTURE_OWNER_ID);
      assert.equal(saved.description, null);
    });

    it('answers 404 for a product of another owner', async () => {
      const first = await create('pro');
      await assert.rejects(() => service.update(first.id, { name: 'X' }, OTHER_OWNER), NotFoundException);
    });

    it('refuses a bad key with a 400', async () => {
      const first = await create('pro');
      await assert.rejects(() => service.update(first.id, { key: 'bad key' }, FIXTURE_OWNER_ID), BadRequestException);
    });
  });

  describe('delete', () => {
    it('refuses to delete a product that still has prices, naming how many', async () => {
      const first = await create('pro');
      prices.prices.push(makePrice({ id: 1, productId: first.id }), makePrice({ id: 2, productId: first.id }));
      await assert.rejects(
        () => service.delete(first.id, FIXTURE_OWNER_ID),
        (e: Error) => e instanceof ConflictException
          && e.message === 'This product still has 2 price(s); move them to another product first',
      );
      assert.equal(products.products.length, 1);
    });

    it('deletes a product without prices', async () => {
      const first = await create('pro');
      prices.prices.push(makePrice({ id: 1, productId: first.id + 1 }));
      await service.delete(first.id, FIXTURE_OWNER_ID);
      assert.equal(products.products.length, 0);
    });

    it('answers 404 for a product of another owner, and deletes nothing', async () => {
      const first = await create('pro');
      await assert.rejects(() => service.delete(first.id, OTHER_OWNER), NotFoundException);
      assert.equal(products.products.length, 1);
    });
  });

  describe('reads', () => {
    it('finds only the owner\'s product by id', async () => {
      products.products.push(product({ id: 5, ownerId: OTHER_OWNER }));
      await assert.rejects(() => service.findById(5, FIXTURE_OWNER_ID), NotFoundException);
      assert.equal((await service.findById(5, OTHER_OWNER)).id, 5);
    });
  });
});
