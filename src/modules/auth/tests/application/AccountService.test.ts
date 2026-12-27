import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { AccountService } from '../../application/services/AccountService';
import { FakeUserStore, fakeHasher, fakeSessions } from '../fixtures/userFakes';

function setup() {
  const store = new FakeUserStore();
  return { store, service: new AccountService(store.asStore(), fakeSessions, fakeHasher) };
}

describe('AccountService', () => {
  it('get returns the account, and 404 for a missing user', async () => {
    const { store, service } = setup();
    const u = store.add({ email: 'a@example.com', name: 'Ann', timezone: 'UTC' });
    assert.deepEqual(await service.get(u.id), { id: u.id, email: 'a@example.com', name: 'Ann', timezone: 'UTC' });
    await assert.rejects(service.get(999), NotFoundException);
  });

  it('updateProfile changes the name, which may be emptied, and the timezone', async () => {
    const { store, service } = setup();
    const u = store.add({ name: 'Ann' });
    assert.equal((await service.updateProfile(u.id, { name: 'Bob', timezone: 'Europe/Kyiv' })).timezone, 'Europe/Kyiv');
    assert.equal((await service.updateProfile(u.id, { name: '  ' })).name, null);
  });

  it('updateProfile leaves the timezone alone when absent, and 400s on bad values', async () => {
    const { store, service } = setup();
    const u = store.add({ timezone: 'UTC' });
    assert.equal((await service.updateProfile(u.id, { name: 'x' })).timezone, 'UTC');
    await assert.rejects(service.updateProfile(u.id, { timezone: 'Nope/Zone' }), /Unknown timezone: Nope\/Zone/);
    await assert.rejects(service.updateProfile(u.id, { name: 'x'.repeat(256) }), BadRequestException);
  });

  it('replacing an email needs the current password', async () => {
    const { store, service } = setup();
    const u = store.add({ email: 'a@example.com', passwordHash: 'h:right-pw' });
    await assert.rejects(service.changeEmail(u.id, { email: 'b@example.com' }), /Current password is incorrect/);
    await assert.rejects(service.changeEmail(u.id, { email: 'b@example.com', currentPassword: 'wrong' }), BadRequestException);
    assert.equal((await service.changeEmail(u.id, { email: 'b@example.com', currentPassword: 'right-pw' })).email, 'b@example.com');
  });

  it('the same email is a no-op, even without the password', async () => {
    const { store, service } = setup();
    const u = store.add({ email: 'a@example.com' });
    assert.equal((await service.changeEmail(u.id, { email: 'A@example.com' })).email, 'a@example.com');
  });

  it('rejects an invalid email with 400 and a taken one with 409', async () => {
    const { store, service } = setup();
    store.add({ email: 'taken@example.com' });
    const u = store.add({ passwordHash: 'h:pw' });
    await assert.rejects(service.changeEmail(u.id, { email: 'nope' }), /Invalid email address: nope/);
    await assert.rejects(service.changeEmail(u.id, { email: 'taken@example.com', currentPassword: 'pw' }), ConflictException);
  });

  it('a unique-index collision on update is also a 409', async () => {
    const { store, service } = setup();
    const u = store.add({ passwordHash: 'h:pw' });
    store.update = async () => { throw { code: 'ER_DUP_ENTRY' }; };
    await assert.rejects(service.changeEmail(u.id, { email: 'b@example.com', currentPassword: 'pw' }), ConflictException);
  });

  it('changePassword checks the current password, bumps the version and returns a token for it', async () => {
    const { store, service } = setup();
    const u = store.add({ passwordHash: 'h:old-pw-1', sessionVersion: 3 });
    await assert.rejects(service.changePassword(u.id, { currentPassword: 'wrong', newPassword: 'new-pw-123' }), /Current password is incorrect/);
    assert.equal((await store.findById(u.id))?.sessionVersion, 3);
    const { token } = await service.changePassword(u.id, { currentPassword: 'old-pw-1', newPassword: 'new-pw-123' });
    const after = await store.findById(u.id);
    assert.equal(after?.passwordHash, 'h:new-pw-123');
    assert.equal(token, `token:${u.id}:4`);
  });

  it('a wrong current password is never a 401', async () => {
    const { store, service } = setup();
    const u = store.add({ passwordHash: 'h:old-pw-1' });
    await assert.rejects(service.changePassword(u.id, { currentPassword: 'x', newPassword: 'new-pw-123' }), (e: { getStatus(): number }) => e.getStatus() === 400);
  });

  it('signOutOthers bumps the version and returns a token for it', async () => {
    const { store, service } = setup();
    const u = store.add({ sessionVersion: 3 });
    assert.deepEqual(await service.signOutOthers(u.id), { token: `token:${u.id}:4` });
  });
});
