import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { jwtUser } from '../../tests/support/users';
import { JwtService } from '@nestjs/jwt';
import { Sessions, type SessionUser } from '../Sessions';

const jwt = new JwtService({ secret: 'test-secret', signOptions: { expiresIn: '1h' } });
const user = (sessionVersion: number, role = 'user'): SessionUser => ({ user: jwtUser(4, { role }), sessionVersion });

function sessionsWith(db: Record<number, SessionUser>) {
  const s = new Sessions(jwt);
  s.useLoader(async (id) => db[id] ?? null);
  return s;
}

describe('Sessions', () => {
  it('a token holds only the user id and the session version', () => {
    const { iat: _iat, exp: _exp, ...claims } = jwt.decode(sessionsWith({}).issue(4, 2));
    assert.deepEqual(claims, { sub: 4, ver: 2 });
  });

  it('a token of the current version gives the user as loaded now, so a changed role counts at once', async () => {
    const db = { 4: user(1, 'admin') };
    const s = sessionsWith(db);
    const token = s.issue(4, 1);
    assert.equal((await s.authenticate(token))?.role, 'admin');
    db[4] = user(1, 'user');
    assert.equal((await s.authenticate(token))?.role, 'user');
  });

  it('bumping the version ends every earlier session', async () => {
    const db = { 4: user(1) };
    const s = sessionsWith(db);
    const old = s.issue(4, 1);
    db[4] = user(2);
    assert.equal(await s.authenticate(old), null);
    assert.equal((await s.authenticate(s.issue(4, 2)))?.sub, 4);
  });

  it('rejects an unknown user, a garbage, an expired and an old-format token', async () => {
    const s = sessionsWith({ 4: user(1) });
    assert.equal(await s.authenticate(s.issue(9, 1)), null);
    assert.equal(await s.authenticate('garbage'), null);
    assert.equal(await s.authenticate(jwt.sign({ sub: 4, ver: 1 }, { expiresIn: -10 })), null);
    assert.equal(await s.authenticate(jwt.sign({ sub: 4, email: 'a@x.io', role: 'admin' })), null);
  });

  it('rejects everything while no loader is registered', async () => {
    const s = new Sessions(jwt);
    assert.equal(await s.authenticate(s.issue(4, 1)), null);
  });

  it('throws when the loader fails, so a database outage is not a sign-out', async () => {
    const s = new Sessions(jwt);
    s.useLoader(async () => { throw new Error('database is down'); });
    await assert.rejects(s.authenticate(s.issue(4, 1)), /database is down/);
  });
});
