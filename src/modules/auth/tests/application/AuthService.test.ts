import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ConflictException, UnauthorizedException } from '@nestjs/common';
import { AuthService } from '../../application/services/AuthService';
import { FakeUserStore, fakeHasher, fakeSessions } from '../fixtures/userFakes';

function setup() {
  const store = new FakeUserStore();
  return { store, service: new AuthService(store.asStore(), fakeSessions, fakeHasher) };
}

describe('AuthService.register', () => {
  it('creates a user with role `user` and signs them in', async () => {
    const { store, service } = setup();
    const { token } = await service.register({ email: ' New@Example.com ', password: 'password1' });
    const [user] = store.users;
    assert.equal(user.email.toString(), 'new@example.com');
    assert.equal(user.role, 'user');
    assert.equal(token, `token:${user.id}:1`);
  });

  it('stores the browser timezone, and treats an unknown one as missing', async () => {
    const { store, service } = setup();
    await service.register({ email: 'a@example.com', password: 'password1', timezone: 'Europe/Berlin' });
    await service.register({ email: 'b@example.com', password: 'password1', timezone: 'Nope/Zone' });
    assert.deepEqual(store.users.map((u) => u.timezone?.toString() ?? null), ['Europe/Berlin', null]);
  });

  it('answers an invalid email with 400, not 500', async () => {
    await assert.rejects(setup().service.register({ email: 'nope', password: 'password1' }), BadRequestException);
  });

  it('answers a taken email with 409, also when the insert collides', async () => {
    const { store, service } = setup();
    store.add({ email: 'a@example.com' });
    await assert.rejects(service.register({ email: 'a@example.com', password: 'password1' }), ConflictException);
    const race = setup();
    race.store.createError = { code: 'ER_DUP_ENTRY' };
    await assert.rejects(race.service.register({ email: 'b@example.com', password: 'password1' }), ConflictException);
  });

  it('passes any other database error on', async () => {
    const { store, service } = setup();
    store.createError = new Error('database is down');
    await assert.rejects(service.register({ email: 'b@example.com', password: 'password1' }), /database is down/);
  });
});

describe('AuthService.login', () => {
  it('signs in with the right password, and answers an unknown email and a wrong password alike', async () => {
    const { store, service } = setup();
    await service.register({ email: 'a@example.com', password: 'secret-pw' });
    assert.equal((await service.login({ email: ' A@example.com ', password: 'secret-pw' })).token, `token:${store.users[0].id}:1`);
    for (const dto of [{ email: 'nobody@example.com', password: 'secret-pw' }, { email: 'a@example.com', password: 'wrong' }]) {
      await assert.rejects(service.login(dto), (e: Error) => e instanceof UnauthorizedException && e.message === 'Invalid credentials');
    }
  });

  it('fills a missing timezone from the browser, and never replaces a known one', async () => {
    const { store, service } = setup();
    await service.register({ email: 'a@example.com', password: 'secret-pw' });
    const zone = () => store.users[0].timezone?.toString() ?? null;
    for (const [sent, expected] of [['+05:30', null], ['Europe/Paris', 'Europe/Paris'], ['Asia/Tokyo', 'Europe/Paris']]) {
      await service.login({ email: 'a@example.com', password: 'secret-pw', timezone: sent! });
      assert.equal(zone(), expected);
    }
  });
});
