import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Slug } from '../../domain/valueObjects/Slug';

describe('Slug', () => {
  describe('create', () => {
    it('lowercases the input', () => {
      assert.equal(Slug.create('Hello World').toString(), 'hello-world');
    });

    it('replaces whitespace and underscores with dashes', () => {
      assert.equal(Slug.create('hello   world_again').toString(), 'hello-world-again');
    });

    it('strips punctuation that is not a word character, space, or dash', () => {
      assert.equal(Slug.create('Hello, World! #1').toString(), 'hello-world-1');
    });

    it('collapses repeated dashes into one', () => {
      assert.equal(Slug.create('hello---world').toString(), 'hello-world');
    });

    it('trims leading and trailing dashes', () => {
      assert.equal(Slug.create('  -Hello World-  ').toString(), 'hello-world');
    });

    it('throws when the input slugifies to an empty string', () => {
      assert.throws(() => Slug.create('!!!'), /Cannot create a valid slug/);
    });

    it('throws when the slugified result is shorter than 2 characters', () => {
      assert.throws(() => Slug.create('a'), /Cannot create a valid slug/);
    });

    it('accepts a slugified result exactly 2 characters long', () => {
      assert.equal(Slug.create('ab').toString(), 'ab');
    });
  });

  describe('fromExisting', () => {
    it('wraps an already-valid slug without re-slugifying it', () => {
      assert.equal(Slug.fromExisting('already-a-slug').toString(), 'already-a-slug');
    });
  });
});
