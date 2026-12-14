import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Product } from '../../domain/models/Product';
import { product } from '../fixtures/payment';

const make = (key: string) => () => product({ key });

describe('Product', () => {
  it('accepts letters, digits and underscores, starting with a letter', () => {
    assert.equal(product({ key: 'pro_plan_2' }).key, 'pro_plan_2');
    assert.equal(product({ key: 'A' }).key, 'A');
  });

  it('rejects a blank key', () => {
    assert.throws(make('   '), /^Error: Key is required$/);
  });

  it('rejects a key longer than 64 characters, and accepts exactly 64', () => {
    assert.throws(make('a'.repeat(65)), /Key must be at most 64 characters/);
    assert.equal(product({ key: 'a'.repeat(64) }).key.length, 64);
  });

  it('rejects a key that starts with a digit or an underscore, or has other characters', () => {
    const message = /Key must start with a letter and contain only letters, digits and underscores/;
    assert.throws(make('1pro'), message);
    assert.throws(make('_pro'), message);
    assert.throws(make('pro-plan'), message);
    assert.throws(make('pro plan'), message);
    assert.throws(make('prò'), message);
  });

  it('applies the same key rule when a product is edited', () => {
    assert.throws(() => product().withUpdates({ key: 'bad key' }), /Key must start with a letter/);
  });

  it('edits the key, name and description, and can clear the description', () => {
    const edited = product({ description: 'old' }).withUpdates({ key: 'plus', name: 'Plus' });
    assert.equal(edited.key, 'plus');
    assert.equal(edited.name, 'Plus');
    assert.equal(edited.description, 'old');
    assert.equal(edited.withUpdates({ description: null }).description, null);
  });

  it('derives the owner-and-key stand-in from the owner and the key, following a rename', () => {
    const p = product({ ownerId: 7, key: 'pro' });
    assert.equal(p.ownerKey, '7:pro');
    assert.equal(p.withUpdates({ key: 'plus' }).ownerKey, '7:plus');
  });

  it('keeps its owner when edited', () => {
    assert.equal(product({ ownerId: 7 }).withUpdates({ name: 'X' }).ownerId, 7);
  });

  it('is exposed as plain JSON', () => {
    const json = new Product({
      id: 3, key: 'pro', name: 'Pro', description: 'd', ownerKey: '1:pro', ownerId: 1,
      createdAt: new Date('2024-01-01T00:00:00Z'), updatedAt: new Date('2024-01-02T00:00:00Z'),
    }).toJSON();
    assert.deepEqual(Object.keys(json).sort(), ['createdAt', 'description', 'id', 'key', 'name', 'ownerId', 'updatedAt']);
  });
});
