import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { jwtUser } from '../../tests/support/users';
import { MEMBER_HOME } from '../../auth/memberHome';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { WebExceptionFilter } from '../errors/WebExceptionFilter';
import { DEFAULT_WEB_REALM, WebErrorRealms, type WebErrorRealm } from '../errors/WebErrorRealms';
import { GENERIC_ERROR } from '../errors/messages';

const HTML = 'text/html,application/xhtml+xml,*/*;q=0.8';
const TOKENS: Record<string, any> = {
  user: jwtUser(2, { email: 'u@x.io', role: 'user' }),
};
const loggedIn = TOKENS.user;

function setup(
  reqOver: Record<string, any> = {},
  opts: { renderError?: Error; headersSent?: boolean; realms?: WebErrorRealms } = {},
) {
  const rec: any = { replies: [], logs: [], headers: {}, ends: 0 };
  const req: any = {
    path: '/pages/3',
    originalUrl: '/pages/3',
    method: 'GET',
    hostname: 'localhost',
    headers: { accept: HTML },
    cookies: {},
    ...reqOver,
  };
  const res: any = {
    headersSent: opts.headersSent ?? false,
    setHeader: (k: string, v: string) => { rec.headers[k] = v; },
    status: (s: number) => { rec.status = s; return res; },
    type: (t: string) => { rec.type = t; return res; },
    send: (b: string) => { rec.sent = b; return res; },
    end: () => { rec.ends++; return res; },
    redirect: (p: string) => { rec.redirect = p; },
    render: (view: string, data: any, cb: (e: Error | null, h?: string) => void) => {
      rec.render = { view, data };
      if (opts.renderError) cb(opts.renderError);
      else cb(null, '<html>');
    },
  };
  const host: any = {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
    getArgByIndex: (i: number) => [req, res][i],
  };
  const app: any = {
    isHeadersSent: () => false,
    reply: (_r: unknown, body: unknown, status: number) => rec.replies.push({ body, status }),
    end: () => { rec.ends++; },
  };
  const sessions = {
    authenticate: async (t: string) => {
      if (t === 'db-down') throw new Error('database is down');
      return TOKENS[t] ?? null;
    },
  } as any;
  const logger = { error: (e: unknown) => rec.logs.push(e) };
  const filter = new WebExceptionFilter(opts.realms ?? new WebErrorRealms(), sessions, app, logger);
  return { filter, host, rec, req };
}

const unauthorized = () => new UnauthorizedException('Invalid token');

describe('WebExceptionFilter', () => {
  describe('API and data requests keep JSON', () => {
    for (const [label, over] of [
      ['/api/pages with Accept html', { path: '/api/pages' }],
      ['/api/webhooks/stripe', { path: '/api/webhooks/stripe' }],
      ['/pages with Accept */*', { headers: { accept: '*/*' } }],
    ] as const) {
      it(label, async () => {
        const { filter, host, rec } = setup(over);
        await filter.respond(unauthorized(), host);
        assert.deepEqual(rec.replies, [
          { body: { statusCode: 401, message: 'Invalid token', error: 'Unauthorized' }, status: 401 },
        ]);
        assert.equal(rec.redirect, undefined);
        assert.equal(rec.render, undefined);
        assert.deepEqual(rec.headers, {});
      });
    }
  });

  describe('HTMX', () => {
    it('401 sets HX-Redirect with the page the user was on and keeps the JSON', async () => {
      const { filter, host, rec } = setup({
        headers: { 'hx-request': 'true', 'hx-current-url': 'http://h/pages?page=2' },
      });
      await filter.respond(unauthorized(), host);
      assert.equal(rec.headers['HX-Redirect'], '/login?reason=expired&returnTo=%2Fpages%3Fpage%3D2');
      assert.equal(rec.replies[0].status, 401);
      assert.equal(rec.replies[0].body.message, 'Invalid token');
    });
    it('401 without HX-Current-URL has no returnTo', async () => {
      const { filter, host, rec } = setup({ headers: { 'hx-request': 'true' } });
      await filter.respond(unauthorized(), host);
      assert.equal(rec.headers['HX-Redirect'], '/login?reason=expired');
    });
    it('other errors keep the JSON and set no HX-Redirect', async () => {
      for (const [err, status, body] of [
        [new NotFoundException('Page #9 not found'), 404, { statusCode: 404, message: 'Page #9 not found', error: 'Not Found' }],
        [new ConflictException('dup'), 409, { statusCode: 409, message: 'dup', error: 'Conflict' }],
        [new Error('x'), 500, { statusCode: 500, message: 'Internal server error' }],
      ] as const) {
        const { filter, host, rec } = setup({ headers: { 'hx-request': 'true' } });
        await filter.respond(err, host);
        assert.deepEqual(rec.replies, [{ body, status }]);
        assert.equal(rec.headers['HX-Redirect'], undefined);
        assert.equal(rec.render, undefined);
      }
    });
  });

  describe('navigation 401', () => {
    it('GET redirects to login with the encoded path and query', async () => {
      const { filter, host, rec } = setup({ originalUrl: '/pages/3?tab=x' });
      await filter.respond(unauthorized(), host);
      assert.equal(rec.redirect, '/login?reason=expired&returnTo=%2Fpages%2F3%3Ftab%3Dx');
      assert.deepEqual(rec.replies, []);
    });
    it('POST redirects without returnTo', async () => {
      const { filter, host, rec } = setup({ method: 'POST' });
      await filter.respond(unauthorized(), host);
      assert.equal(rec.redirect, '/login?reason=expired');
    });
    it('an unsafe originalUrl is dropped', async () => {
      const { filter, host, rec } = setup({ originalUrl: '//evil.example' });
      await filter.respond(unauthorized(), host);
      assert.equal(rec.redirect, '/login?reason=expired');
    });
  });

  describe('error pages', () => {
    it('a logged-in 404 renders in the shell', async () => {
      const { filter, host, rec } = setup({ user: loggedIn });
      await filter.respond(new NotFoundException('Page #9 not found'), host);
      assert.equal(rec.render.view, 'errors/error');
      assert.deepEqual(rec.render.data, {
        layout: 'layouts/main',
        status: 404,
        message: 'Page #9 not found',
        homeHref: MEMBER_HOME,
        user: { id: 2, email: 'u@x.io', role: 'user', isAdmin: false, timezone: null, label: 'u@x.io' },
        pageTitle: '404',
      });
      assert.equal(rec.status, 404);
      assert.equal(rec.sent, '<html>');
    });
    it('unmatched URL: "Page not found." and a session cookie gives the shell', async () => {
      const { filter, host, rec } = setup({ path: '/nope', cookies: { access_token: 'user' } });
      await filter.respond(new NotFoundException('Cannot GET /nope'), host);
      assert.equal(rec.render.data.message, 'Page not found.');
      assert.equal(rec.render.data.user.email, 'u@x.io');
      assert.equal(rec.render.data.homeHref, MEMBER_HOME);
    });
    it('a revoked token or a failing session lookup is "no viewer": the page still renders, without the shell user', async () => {
      for (const access_token of ['revoked', 'db-down']) {
        const { filter, host, rec } = setup({ path: '/nope', cookies: { access_token } });
        await filter.respond(new NotFoundException('Cannot GET /nope'), host);
        assert.equal(rec.render.view, 'errors/error');
        assert.equal(rec.render.data.user, null);
      }
    });
    it('unmatched URL without a cookie has the public header and links to /', async () => {
      const { filter, host, rec } = setup({ path: '/nope' });
      await filter.respond(new NotFoundException('Cannot GET /nope'), host);
      assert.equal(rec.render.data.user, null);
      assert.equal(rec.render.data.homeHref, '/');
    });
    it('an invalid cookie is treated as logged out', async () => {
      const { filter, host, rec } = setup({ cookies: { access_token: 'garbage' } });
      await filter.respond(new NotFoundException('Cannot GET /nope'), host);
      assert.equal(rec.render.data.user, null);
    });
    it('a viewer the realm does not count as a member gets the public header', async () => {
      const realms = new WebErrorRealms();
      realms.register({ ...DEFAULT_WEB_REALM, name: 'members-only', isMember: () => false });
      const { filter, host, rec } = setup({ user: loggedIn }, { realms });
      await filter.respond(new ForbiddenException('Insufficient permissions'), host);
      assert.equal(rec.render.data.user, null);
      assert.equal(rec.render.data.homeHref, '/');
      assert.equal(rec.render.data.layout, 'layouts/main');
      assert.equal(rec.status, 403);
    });
    it('400 shows the server message', async () => {
      const msg = 'Validation failed (numeric string is expected)';
      const { filter, host, rec } = setup();
      await filter.respond(new BadRequestException(msg), host);
      assert.equal(rec.status, 400);
      assert.equal(rec.render.data.message, msg);
    });
    it('a message array shows its first entry', async () => {
      const { filter, host, rec } = setup();
      await filter.respond(new BadRequestException(['name is required', 'x']), host);
      assert.equal(rec.render.data.message, 'name is required');
    });
    it('5xx never shows the exception text and is logged once', async () => {
      const { filter, host, rec } = setup();
      await filter.respond(new Error('db exploded'), host);
      assert.equal(rec.status, 500);
      assert.equal(rec.render.data.message, GENERIC_ERROR);
      assert.ok(!JSON.stringify(rec.render.data).includes('db exploded'));
      assert.ok(!String(rec.sent).includes('db exploded'));
      assert.equal(rec.logs.length, 1);
    });
    it('a 5xx HttpException gets the generic text and no log', async () => {
      const { filter, host, rec } = setup();
      await filter.respond(new ServiceUnavailableException('Upstream down'), host);
      assert.equal(rec.status, 503);
      assert.equal(rec.render.data.message, GENERIC_ERROR);
      assert.equal(rec.logs.length, 0);
    });
    it('an http-errors shaped error keeps its 4xx status', async () => {
      const { filter, host, rec } = setup();
      await filter.respond(Object.assign(new Error('request entity too large'), { statusCode: 413 }), host);
      assert.equal(rec.status, 413);
      assert.equal(rec.render.data.message, 'request entity too large');
    });
  });

  it('bare-layout routes get the plain layout, even for a logged-in viewer', async () => {
    const { filter, host, rec } = setup({ renderLayout: 'layouts/bare', user: loggedIn });
    await filter.respond(new NotFoundException('Page "x" not found'), host);
    assert.equal(rec.render.data.layout, 'layouts/plain');
    assert.equal(rec.render.data.user, null);
    assert.equal(rec.render.data.homeHref, '/');
    assert.equal(rec.status, 404);
  });

  describe('registered realm', () => {
    const realmWith = (context?: WebErrorRealm['context']): WebErrorRealm => ({
      ...DEFAULT_WEB_REALM,
      name: 'x',
      matches: (p) => p.startsWith('/x/'),
      layout: 'layouts/x',
      unauthenticatedPath: (r) => `/x/login?back=${r ?? ''}`,
      context,
    });
    const withRealm = (r: WebErrorRealm) => {
      const realms = new WebErrorRealms();
      realms.register(r);
      return realms;
    };
    it('its context and layout are used', async () => {
      const { filter, host, rec } = setup({ path: '/x/1' }, { realms: withRealm(realmWith(async () => ({ brand: 1 }))) });
      await filter.respond(new NotFoundException('gone'), host);
      assert.equal(rec.render.data.brand, 1);
      assert.equal(rec.render.data.layout, 'layouts/x');
    });
    it('a failing context is swallowed', async () => {
      const { filter, host, rec } = setup({ path: '/x/1' }, { realms: withRealm(realmWith(async () => { throw new Error('no'); })) });
      await filter.respond(new NotFoundException('gone'), host);
      assert.equal(rec.render.data.brand, undefined);
      assert.equal(rec.render.data.layout, 'layouts/x');
    });
    it('its unauthenticatedPath drives the redirect and HX-Redirect', async () => {
      const a = setup({ path: '/x/1', originalUrl: '/x/1' }, { realms: withRealm(realmWith()) });
      await a.filter.respond(unauthorized(), a.host);
      assert.equal(a.rec.redirect, '/x/login?back=/x/1');
      const b = setup({ path: '/x/1', headers: { 'hx-request': 'true' } }, { realms: withRealm(realmWith()) });
      await b.filter.respond(unauthorized(), b.host);
      assert.equal(b.rec.headers['HX-Redirect'], '/x/login?back=');
    });
  });

  describe('edge cases', () => {
    it('headers already sent: only end()', async () => {
      const { filter, host, rec } = setup({}, { headersSent: true });
      await filter.respond(new NotFoundException('x'), host);
      assert.equal(rec.ends, 1);
      assert.equal(rec.render, undefined);
      assert.equal(rec.status, undefined);
    });
    it('a render failure falls back to escaped HTML with the original status', async () => {
      const { filter, host, rec } = setup({}, { renderError: new Error('no view') });
      await filter.respond(new BadRequestException('<b>bad</b>'), host);
      assert.equal(rec.status, 400);
      assert.ok(rec.sent.includes('&lt;b&gt;bad&lt;/b&gt;'));
      assert.ok(!rec.sent.includes('<b>'));
      assert.equal(rec.logs.length, 1);
    });
  });
});
