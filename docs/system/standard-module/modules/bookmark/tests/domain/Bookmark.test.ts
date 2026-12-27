import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Bookmark } from '../../domain/models/Bookmark';
import { WebAddress } from '../../domain/valueObjects/WebAddress';
import { makeBookmark } from '../fixtures/Bookmark.generated';

describe('Bookmark.prepare', () => {
  it('trims the title, normalises the address and fills the defaults', () => {
    assert.deepEqual(Bookmark.prepare({ title: '  Docs ', url: ' https://example.com ' }), {
      title: 'Docs', url: 'https://example.com/', description: null, pinned: false,
    });
  });

  it('refuses a blank title', () => {
    assert.throws(() => Bookmark.prepare({ title: '  ', url: 'https://example.com' }), /Title must not be empty/);
  });
});

describe('Bookmark.withUpdates', () => {
  it('changes only what it is given, on a new instance', () => {
    const before = makeBookmark({ title: 'Old', description: 'kept' });
    const after = before.withUpdates({ title: 'New' });
    assert.equal(after.title, 'New');
    assert.equal(after.description, 'kept');
    assert.equal(after.url.toString(), before.url.toString());
    assert.equal(before.title, 'Old');
    assert.ok(after.updatedAt > before.updatedAt);
  });

  it('clears the description with null', () => {
    assert.equal(makeBookmark({ description: 'x' }).withUpdates({ description: null }).description, null);
  });

  it('applies the same rules as a new bookmark', () => {
    assert.throws(() => makeBookmark().withUpdates({ title: ' ' }), /Title must not be empty/);
    assert.throws(() => makeBookmark().withUpdates({ url: 'nope' }), /full URL/);
  });
});

describe('WebAddress', () => {
  it('accepts only http and https', () => {
    assert.throws(() => WebAddress.create('javascript:alert(1)'), /must start with http/);
    assert.equal(WebAddress.create('http://example.com/a').host, 'example.com');
  });

  it('loads a stored value without checking it', () => {
    assert.equal(WebAddress.fromExisting('old value').toString(), 'old value');
    assert.equal(WebAddress.fromExisting('old value').host, 'old value');
  });
});
