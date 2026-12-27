import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { makeUser } from '../fixtures/userFakes';

describe('User', () => {
  it('withProfile trims the name, clears a blank one, and leaves out what is not given', () => {
    const user = makeUser({ name: 'Ann', timezone: 'UTC', role: 'admin', sessionVersion: 7 });
    assert.equal(user.withProfile({ name: ' Bob ' }).name, 'Bob');
    assert.equal(user.withProfile({ name: '  ' }).name, null);
    assert.equal(user.withProfile({ name: null }).name, null);
    const moved = user.withProfile({ timezone: 'Asia/Tokyo' });
    assert.deepEqual([moved.name, moved.timezone?.toString(), moved.role, moved.sessionVersion], ['Ann', 'Asia/Tokyo', 'admin', 7]);
  });

  it('withProfile refuses a name over 255 characters and an unknown timezone', () => {
    assert.throws(() => makeUser().withProfile({ name: 'x'.repeat(256) }), /at most 255/);
    assert.throws(() => makeUser().withProfile({ timezone: 'Nope/Zone' }), /Unknown timezone/);
  });

  it('withEmail normalises and checks the address', () => {
    assert.equal(makeUser().withEmail(' New@Example.com ').email.toString(), 'new@example.com');
    assert.throws(() => makeUser().withEmail('nope'), /Invalid email/);
  });
});
