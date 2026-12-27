import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Email } from '../../domain/valueObjects/Email';

describe('Email', () => {
  it('normalises a valid address', () => {
    assert.equal(Email.create('  A@B.co ').toString(), 'a@b.co');
  });

  it('accepts 255 characters and rejects more', () => {
    const ok = `${'a'.repeat(255 - 5)}@b.co`;
    assert.equal(ok.length, 255);
    assert.equal(Email.create(ok).toString().length, 255);
    assert.throws(() => Email.create(`a${ok}`), /Invalid email address/);
  });
});
