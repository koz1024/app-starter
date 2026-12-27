import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { toViewUser } from '../render-x.interceptor';
import { jwtUser } from '../../tests/support/users';

describe('toViewUser', () => {
  it('label is the name, or the email without one', () => {
    const named = toViewUser(jwtUser(3, { name: 'Ann', email: 'a@x.io', timezone: 'UTC' }));
    assert.deepEqual(named, { id: 3, email: 'a@x.io', role: 'user', isAdmin: false, timezone: 'UTC', label: 'Ann' });
    assert.equal(toViewUser(jwtUser(3, { email: 'a@x.io' }))?.label, 'a@x.io');
  });
  it('no user is null', () => {
    assert.equal(toViewUser(undefined), null);
  });
});
