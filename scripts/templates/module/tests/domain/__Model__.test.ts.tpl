import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { __Model__ } from '../../domain/models/__Model__';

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

describe('__Model__', () => {
  describe('rename', () => {
    it('returns a new instance with the trimmed name', () => {
      const __model__ = make__Model__({ name: 'Old Name' });
      const renamed = __model__.rename('  New Name  ');

      assert.equal(renamed.name, 'New Name');
      assert.equal(__model__.name, 'Old Name', 'original instance must stay untouched');
      assert.notEqual(renamed, __model__);
    });

    it('bumps updatedAt', () => {
      const __model__ = make__Model__({ updatedAt: new Date('2024-01-01T00:00:00Z') });
      const renamed = __model__.rename('New Name');
      assert.ok(renamed.updatedAt.getTime() > __model__.updatedAt.getTime());
    });

    it('throws when the new name is empty or blank', () => {
      const __model__ = make__Model__();
      assert.throws(() => __model__.rename(''), /Name must not be empty/);
      assert.throws(() => __model__.rename('   '), /Name must not be empty/);
    });
  });

  describe('toJSON', () => {
    it('includes all fields', () => {
      const createdAt = new Date('2024-01-01T00:00:00Z');
      const updatedAt = new Date('2024-01-02T00:00:00Z');
      const __model__ = make__Model__({
        id: 7,
        name: 'JSON __Title__',
        ownerId: 3,
        createdAt,
        updatedAt,
      });

      assert.deepEqual(__model__.toJSON(), {
        id: 7,
        name: 'JSON __Title__',
        ownerId: 3,
        createdAt,
        updatedAt,
      });
    });
  });
});
