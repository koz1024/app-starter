import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Page } from '../../domain/models/Page';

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

describe('Page', () => {
  it('wraps the raw slug string in a Slug value object', () => {
    const page = makePage({ slug: 'my-page' });
    assert.equal(page.slug.toString(), 'my-page');
  });

  describe('publish', () => {
    it('returns a new instance with published set to true', () => {
      const page = makePage({ published: false });
      const published = page.publish();

      assert.equal(published.published, true);
      assert.equal(page.published, false, 'original instance must stay untouched');
      assert.notEqual(published, page);
    });

    it('bumps updatedAt', () => {
      const page = makePage({ updatedAt: new Date('2024-01-01T00:00:00Z') });
      const published = page.publish();
      assert.ok(published.updatedAt.getTime() > page.updatedAt.getTime());
    });
  });

  describe('unpublish', () => {
    it('returns a new instance with published set to false', () => {
      const page = makePage({ published: true });
      const unpublished = page.unpublish();

      assert.equal(unpublished.published, false);
      assert.equal(page.published, true, 'original instance must stay untouched');
    });
  });

  describe('rename', () => {
    it('returns a new instance with the trimmed title', () => {
      const page = makePage({ title: 'Old Title' });
      const renamed = page.rename('  New Title  ');

      assert.equal(renamed.title, 'New Title');
      assert.equal(page.title, 'Old Title', 'original instance must stay untouched');
    });

    it('throws when the new title is empty or blank', () => {
      const page = makePage();
      assert.throws(() => page.rename(''), /Title must not be empty/);
      assert.throws(() => page.rename('   '), /Title must not be empty/);
    });
  });

  describe('toJSON', () => {
    it('serializes the slug to its string form and includes all fields', () => {
      const createdAt = new Date('2024-01-01T00:00:00Z');
      const updatedAt = new Date('2024-01-02T00:00:00Z');
      const page = makePage({
        id: 7,
        slug: 'json-page',
        title: 'JSON Page',
        content: 'Body',
        published: true,
        authorId: 3,
        createdAt,
        updatedAt,
      });

      assert.deepEqual(page.toJSON(), {
        id: 7,
        slug: 'json-page',
        title: 'JSON Page',
        content: 'Body',
        published: true,
        authorId: 3,
        createdAt,
        updatedAt,
      });
    });
  });
});
