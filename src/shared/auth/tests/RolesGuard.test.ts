import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { jwtUser } from '../../tests/support/users';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { JwtUser } from '../JwtUser';
import { RolesGuard } from '../RolesGuard';

const TOKENS: Record<string, JwtUser> = {
  admin: jwtUser(1, { email: 'a@x.io', role: 'admin' }),
  user: jwtUser(2, { email: 'u@x.io', role: 'user' }),
  editor: jwtUser(3, { email: 'e@x.io', role: 'editor' }),
};

function run(meta: string[] | undefined, auth?: { bearer?: string; cookie?: string }) {
  const reflector = { getAllAndOverride: () => meta } as any;
  const sessions = {
    authenticate: async (t: string) => {
      if (t === 'db-down') throw new Error('database is down');
      return TOKENS[t] ?? null;
    },
  };
  const req: any = {
    headers: auth?.bearer ? { authorization: `Bearer ${auth.bearer}` } : {},
    cookies: auth?.cookie ? { access_token: auth.cookie } : {},
  };
  const ctx = {
    getHandler: () => null,
    getClass: () => null,
    switchToHttp: () => ({ getRequest: () => req }),
  } as any;
  const result = new RolesGuard(reflector, sessions).canActivate(ctx);
  return { result, req };
}

const passes = async (meta: string[] | undefined, bearer?: string) =>
  assert.equal(await run(meta, { bearer }).result, true);
const forbidden = (meta: string[], bearer: string) =>
  assert.rejects(run(meta, { bearer }).result, (e: any) => e instanceof ForbiddenException && e.message === 'Insufficient permissions');

describe('RolesGuard', () => {
  for (const role of ['authenticated', 'owner']) {
    describe(`@Roles('${role}')`, () => {
      it('admits any logged-in user', async () => {
        for (const t of ['admin', 'user', 'editor']) await passes([role], t);
      });
      it('no token is 401 Authentication required', async () => {
        await assert.rejects(run([role]).result, (e: any) => e instanceof UnauthorizedException && e.message === 'Authentication required');
      });
      it('invalid token is 401 Invalid token', async () => {
        await assert.rejects(run([role], { bearer: 'nope' }).result, (e: any) => e instanceof UnauthorizedException && e.message === 'Invalid token');
      });
      it('cookie fallback behaves like the Bearer header', async () => {
        assert.equal(await run([role], { cookie: 'user' }).result, true);
        await assert.rejects(run([role], { cookie: 'nope' }).result, UnauthorizedException);
      });
    });
  }

  describe("@Roles('admin')", () => {
    it('admits only admin', async () => {
      await passes(['admin'], 'admin');
      await forbidden(['admin'], 'user');
      await forbidden(['admin'], 'editor');
    });
    it('no token is 401', async () => {
      await assert.rejects(run(['admin']).result, UnauthorizedException);
    });
  });

  describe("@Roles('all') and no metadata", () => {
    it('always pass and set req.user from a valid token', async () => {
      for (const meta of [['all'], undefined]) {
        const r = run(meta, { bearer: 'user' });
        assert.equal(await r.result, true);
        assert.equal(r.req.user.role, 'user');
        assert.equal(await run(meta).result, true);
        assert.equal(await run(meta, { bearer: 'nope' }).result, true);
      }
    });
  });

  it('a failing user lookup is an error, not a sign-out', async () => {
    await assert.rejects(run(['authenticated'], { bearer: 'db-down' }).result, /database is down/);
  });

  describe("combined ['admin', 'editor']", () => {
    it('admits either literal role, rejects others', async () => {
      await passes(['admin', 'editor'], 'admin');
      await passes(['admin', 'editor'], 'editor');
      await forbidden(['admin', 'editor'], 'user');
    });
  });
});
