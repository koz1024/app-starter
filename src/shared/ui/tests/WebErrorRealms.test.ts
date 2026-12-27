import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { jwtUser } from '../../tests/support/users';
import { MEMBER_HOME } from '../../auth/memberHome';
import { DEFAULT_WEB_REALM, WebErrorRealms, type WebErrorRealm } from '../errors/WebErrorRealms';

const fake = (name: string, matches: (p: string) => boolean): WebErrorRealm => ({
  ...DEFAULT_WEB_REALM,
  name,
  matches,
});

describe('WebErrorRealms', () => {
  it('resolves the default realm when nothing is registered', () => {
    assert.equal(new WebErrorRealms().resolve('/anything'), DEFAULT_WEB_REALM);
  });
  it('default realm: login path, home, membership', () => {
    assert.equal(DEFAULT_WEB_REALM.unauthenticatedPath('/a'), '/login?reason=expired&returnTo=%2Fa');
    assert.equal(DEFAULT_WEB_REALM.homeHref(true), MEMBER_HOME);
    assert.equal(DEFAULT_WEB_REALM.homeHref(false), '/');
    const u = (role: string) => jwtUser(1, { email: 'x@x.io', role });
    assert.equal(DEFAULT_WEB_REALM.isMember(u('admin')), true);
    assert.equal(DEFAULT_WEB_REALM.isMember(u('user')), true);
  });
  it('a registered realm wins only for its paths', () => {
    const r = new WebErrorRealms();
    const x = fake('x', (p) => p.startsWith('/x/'));
    r.register(x);
    assert.equal(r.resolve('/x/1'), x);
    assert.equal(r.resolve('/xy'), DEFAULT_WEB_REALM);
  });
  it('first registered wins; re-registering a name replaces it in place', () => {
    const r = new WebErrorRealms();
    const a = fake('a', () => true);
    const b = fake('b', () => true);
    r.register(a);
    r.register(b);
    assert.equal(r.resolve('/z'), a);
    const a2 = fake('a', () => true);
    r.register(a2);
    assert.equal(r.resolve('/z'), a2);
  });
});
