import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PasswordHasher } from '../../application/services/PasswordHasher';

describe('PasswordHasher', () => {
  it('verifies its own hash only with the right password; a malformed hash is false', async () => {
    const hasher = new PasswordHasher();
    const hash = await hasher.hash('right-password');
    assert.match(hash, /^\$2[aby]\$12\$/);
    assert.equal(await hasher.verify('right-password', hash), true);
    assert.equal(await hasher.verify('wrong-password', hash), false);
    assert.equal(await hasher.verify('x', 'not a hash'), false);
  });
});
