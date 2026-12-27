import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { HomePages, type HomePage } from '../../application/home/HomePages';
import { AuthWebController } from '../../infrastructure/controllers/AuthWebController';
import { RenderRedirect, RenderView } from '../../../../shared/ui/render-x.interceptor';
import { MEMBER_HOME } from '../../../../shared/auth/memberHome';
import { jwtUser } from '../../../../shared/tests/support/users';

const user = jwtUser(1);

describe('HomePages', () => {
  it('has no page until one is registered, and the last one replaces the earlier', () => {
    const homes = new HomePages();
    assert.equal(homes.current(), null);
    const a: HomePage = { render: async () => new RenderRedirect('/a') };
    const b: HomePage = { render: async () => new RenderRedirect('/b') };
    homes.use(a);
    homes.use(b);
    assert.equal(homes.current(), b);
  });
});

describe('GET / (landing)', () => {
  const controller = (homes: HomePages) => new AuthWebController({} as never, homes);

  it('signed in with a home page: delegates with the query', async () => {
    const homes = new HomePages();
    let seen: unknown;
    homes.use({
      render: async (_u, q) => {
        seen = q;
        return new RenderView('x/views/y', {});
      },
    });
    const out = await controller(homes).landing({} as never, user, { day: '2026-12-21' }, undefined);
    assert.ok(out instanceof RenderView);
    assert.deepEqual(seen, { day: '2026-12-21' });
  });

  it('signed in with none registered: redirects to the member home', () => {
    const out = controller(new HomePages()).landing({} as never, user, {}, undefined) as RenderRedirect;
    assert.ok(out instanceof RenderRedirect);
    assert.equal(out.path, MEMBER_HOME);
  });

  it('signed out on an HTMX request: 401 Authentication required', () => {
    assert.throws(() => controller(new HomePages()).landing({} as never, undefined, {}, 'true'), {
      message: 'Authentication required',
    });
  });

  it('signed out on a full-page request: the landing page', () => {
    const out = controller(new HomePages()).landing({} as never, undefined, {}, undefined) as Record<string, unknown>;
    assert.ok('appName' in out && 'tagline' in out);
  });
});
