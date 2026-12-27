import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { jwtUser } from '../../tests/support/users';
import { ForbiddenException } from '@nestjs/common';
import { ownerScope } from '../ownerScope';
import { assertOwner } from '../assertOwner';
import { assertOwnerOrAdmin } from '../assertOwnerOrAdmin';
import type { JwtUser } from '../JwtUser';

const u = (role: string, sub = 7): JwtUser => jwtUser(sub, { email: 'x@x.io', role });

describe('ownerScope', () => {
  it('is unscoped for admin', () => {
    assert.equal(ownerScope(u('admin')), undefined);
  });
  it('is the user id for any other role', () => {
    assert.equal(ownerScope(u('user', 9)), 9);
    assert.equal(ownerScope(u('editor', 4)), 4);
  });
});

describe('assertOwnerOrAdmin', () => {
  it('lets admin through on another owner resource', () => {
    assert.doesNotThrow(() => assertOwnerOrAdmin(u('admin', 1), 99));
  });
  it('lets a user through on own, rejects on other', () => {
    assert.doesNotThrow(() => assertOwnerOrAdmin(u('user', 5), 5));
    assert.throws(() => assertOwnerOrAdmin(u('user', 5), 6), ForbiddenException);
  });
});

describe('assertOwner', () => {
  it('lets the owner through', () => {
    assert.doesNotThrow(() => assertOwner(u('user', 5), 5));
  });
  it('has no admin bypass', () => {
    assert.throws(() => assertOwner(u('admin', 1), 99), ForbiddenException);
  });
});
