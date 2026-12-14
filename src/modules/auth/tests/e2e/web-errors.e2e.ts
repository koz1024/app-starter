import { test, expect, request, type APIRequestContext, type APIResponse } from '@playwright/test';
import { BASE_URL, HX, unique, userApi, type JsonClient } from '../../../../shared/tests/support/e2e';

/**
 * Web errors (src/shared/ui/errors): a 401 on a browser navigation or an HTMX request sends the
 * browser to /login (and back, through a safe returnTo); other errors on a browser navigation are
 * HTML error pages; /api/*, HTMX errors and non-HTML clients keep Nest's JSON.
 */
test.describe('web errors', { tag: '@web-errors' }, () => {
  const EXPIRED = 'Your session has expired. Please log in again.';
  const HTML = { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' };
  const NO_FOLLOW = { maxRedirects: 0 } as const;
  const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@example.com';
  const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'change-me-123';

  let anon: APIRequestContext;
  let owner: JsonClient;
  let other: JsonClient;
  let pageId: number;

  const cookie = (token: string) => ({ cookie: `access_token=${token}` });
  const text = async (res: APIResponse) => res.text();
  /** Handlebars escapes `=` in attribute values as `&#x3D;`; same text for the browser. */
  const decodeEq = (html: string) => html.replace(/&#x3D;/g, '=');
  const messageOf = (html: string) => /<h1 class="error-page__message">([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? '';
  const hasShell = (html: string) => html.includes('<aside class="sidebar"');
  const hasPublicHeader = (html: string) => html.includes('<header class="public-header">');
  const homeLink = (html: string) => /<a class="btn btn--primary" href="([^"]*)">Back to home<\/a>/.exec(html)?.[1];

  test.beforeAll(async () => {
    // `anon` must stay cookie-free: a login response would set access_token in its jar.
    anon = await request.newContext({ baseURL: BASE_URL });
    owner = await userApi();
    other = await userApi();
    pageId = (await owner.post('/api/pages', { title: unique('Owned page'), content: 'x' })).id;
  });

  test.afterAll(async () => {
    await owner?.dispose();
    await other?.dispose();
    await anon?.dispose();
  });

  // ---------------------------------------------------------------- 401 on HTMX

  test('HTMX 401: HX-Redirect to login with the returnTo of HX-Current-URL, JSON body unchanged', async () => {
    const res = await anon.get('/pages/new', {
      headers: { ...HX, ...cookie('garbage'), 'hx-current-url': `${BASE_URL}/pages?page=2` },
    });
    expect(res.status()).toBe(401);
    expect(res.headers()['hx-redirect']).toBe('/login?reason=expired&returnTo=%2Fpages%3Fpage%3D2');
    expect(await res.json()).toEqual({ message: 'Invalid token', error: 'Unauthorized', statusCode: 401 });
  });

  test('HTMX 401 without HX-Current-URL (and with no cookie at all): no returnTo', async () => {
    const res = await anon.get('/pages/new', { headers: HX });
    expect(res.status()).toBe(401);
    expect(res.headers()['hx-redirect']).toBe('/login?reason=expired');
    expect((await res.json()).message).toBe('Authentication required');
  });

  test('HTMX 401 on a non-GET keeps the HX-Current-URL returnTo', async () => {
    const res = await anon.post('/pages', {
      headers: { ...HX, 'hx-current-url': `${BASE_URL}/pages/new` },
      form: { title: 'x' },
    });
    expect(res.status()).toBe(401);
    expect(res.headers()['hx-redirect']).toBe('/login?reason=expired&returnTo=%2Fpages%2Fnew');
  });

  test('HTMX 401: an unsafe HX-Current-URL path is dropped, not redirected to', async () => {
    const res = await anon.get('/pages/new', { headers: { ...HX, 'hx-current-url': 'http://evil.example//evil.example/x' } });
    expect(res.status()).toBe(401);
    expect(res.headers()['hx-redirect']).toBe('/login?reason=expired');
    const junk = await anon.get('/pages/new', { headers: { ...HX, 'hx-current-url': 'not a url' } });
    expect(junk.headers()['hx-redirect']).toBe('/login?reason=expired');
  });

  // ---------------------------------------------------------------- the login page

  test('the login page shows the notice for reason=expired, and only then', async () => {
    const withReason = await text(await anon.get('/login?reason=expired&returnTo=%2Fpages%2Fnew', { headers: HTML }));
    expect(withReason).toContain(`<div class="flash flash--info" role="status">${EXPIRED}</div>`);
    expect(decodeEq(withReason)).toContain('<input type="hidden" name="returnTo" value="/pages/new" />');
    const without = await text(await anon.get('/login', { headers: HTML }));
    expect(without).not.toContain(EXPIRED);
    expect(without).not.toContain('name="returnTo"');
    const otherReason = await text(await anon.get('/login?reason=other', { headers: HTML }));
    expect(otherReason).not.toContain(EXPIRED);
  });

  test('an invalid token on /login itself (a public route) does not 401: the form renders', async () => {
    const res = await anon.get('/login?reason=expired', { headers: { ...HTML, ...cookie('garbage') } });
    expect(res.status()).toBe(200);
    expect(await res.text()).toContain(EXPIRED);
  });

  // ---------------------------------------------------------------- 401 on a navigation

  test('navigation GET 401 with a bad cookie: 302 to login with the path+query as returnTo', async () => {
    const res = await anon.get('/pages/new?x=1', { headers: { ...HTML, ...cookie('garbage') }, ...NO_FOLLOW });
    expect(res.status()).toBe(302);
    expect(res.headers().location).toBe('/login?reason=expired&returnTo=%2Fpages%2Fnew%3Fx%3D1');
  });

  test('navigation GET 401 with no cookie: the same redirect', async () => {
    const res = await anon.get('/pages/new', { headers: HTML, ...NO_FOLLOW });
    expect(res.status()).toBe(302);
    expect(res.headers().location).toBe('/login?reason=expired&returnTo=%2Fpages%2Fnew');
  });

  test('navigation with a non-GET method: 302 to login without returnTo', async () => {
    for (const method of ['post', 'put', 'delete'] as const) {
      const path = method === 'post' ? '/pages' : `/pages/${pageId}`;
      const res = await anon[method](path, { headers: HTML, ...NO_FOLLOW });
      expect(res.status(), method).toBe(302);
      expect(res.headers().location, method).toBe('/login?reason=expired');
    }
  });

  test('following the redirect lands on the login page with the notice, never JSON', async () => {
    const res = await anon.get('/pages/new', { headers: HTML });
    expect(res.status()).toBe(200);
    const body = await res.text();
    expect(body).toContain(EXPIRED);
    expect(body.trimStart().startsWith('{')).toBe(false);
  });

  // ---------------------------------------------------------------- login returnTo

  /** Posts the login form from a throwaway client: a success sets access_token, which a shared cookie jar would keep. */
  const postLogin = async (data: Parameters<APIRequestContext['post']>[1]) => {
    const ctx = await request.newContext({ baseURL: BASE_URL });
    try {
      const res = await ctx.post('/login', data);
      const body = await res.text();
      const status = res.status();
      const headers = res.headers();
      return { status: () => status, headers: () => headers, text: async () => body };
    } finally {
      await ctx.dispose();
    }
  };
  const loginForm = (extra: Record<string, string> = {}) => ({ form: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD, ...extra }, ...NO_FOLLOW });

  test('a successful login redirects to a safe returnTo', async () => {
    for (const to of ['/pages/new', '/pages?page=2', '/pages/a-b']) {
      const res = await postLogin(loginForm({ returnTo: to }));
      expect(res.status(), to).toBe(302);
      expect(res.headers().location, to).toBe(to);
      expect(res.headers()['set-cookie'], to).toContain('access_token=');
    }
  });

  test('an unsafe or missing returnTo falls back to /pages', async () => {
    const bad = ['https://evil.example/x', '//evil.example', '/\\evil.example', '/a\\b', 'javascript:alert(1)', '/a\r\nSet-Cookie: x=1', '/' + 'a'.repeat(2048), ''];
    for (const to of bad) {
      const res = await postLogin(loginForm({ returnTo: to }));
      expect(res.status(), JSON.stringify(to.slice(0, 30))).toBe(302);
      expect(res.headers().location, JSON.stringify(to.slice(0, 30))).toBe('/pages');
    }
    expect((await postLogin(loginForm())).headers().location).toBe('/pages');
  });

  test('a failed login keeps a safe returnTo in the form, drops an unsafe one, and escapes it', async () => {
    const wrong = (returnTo: string) => postLogin({ form: { email: ADMIN_EMAIL, password: 'wrong-password', returnTo }, ...NO_FOLLOW });
    const kept = await wrong('/pages/new');
    expect(kept.status()).toBeLessThan(300);
    const html = decodeEq(await kept.text());
    expect(html).toContain('Invalid credentials.');
    expect(html).toContain('<input type="hidden" name="returnTo" value="/pages/new" />');

    const dropped = decodeEq(await (await wrong('//evil.example')).text());
    expect(dropped).toContain('Invalid credentials.');
    expect(dropped).not.toContain('name="returnTo"');

    const escaped = decodeEq(await (await wrong('/a"><script>alert(1)</script>')).text());
    expect(escaped).not.toContain('<script>alert(1)</script>');
    expect(escaped).toContain('value="/a&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"');
  });

  test('a user who is already logged in is redirected by the same rule, on both token carriers', async () => {
    for (const carrier of [cookie(owner.token!), { authorization: `Bearer ${owner.token}` }]) {
      const ok = await anon.get('/login?returnTo=%2Fpages%2Fnew', { headers: { ...HTML, ...carrier }, ...NO_FOLLOW });
      expect(ok.status()).toBe(302);
      expect(ok.headers().location).toBe('/pages/new');
      const evil = await anon.get('/login?returnTo=%2F%2Fevil.example', { headers: { ...HTML, ...carrier }, ...NO_FOLLOW });
      expect(evil.headers().location).toBe('/pages');
      const none = await anon.get('/login', { headers: { ...HTML, ...carrier }, ...NO_FOLLOW });
      expect(none.headers().location).toBe('/pages');
    }
  });

  // ---------------------------------------------------------------- error pages

  test('an unmatched URL: "Page not found." in the shell for a logged-in user, status kept, link to /pages', async () => {
    const res = await anon.get('/no-such-page/x', { headers: { ...HTML, ...cookie(owner.token!) } });
    expect(res.status()).toBe(404);
    expect(res.headers()['content-type']).toContain('text/html');
    const html = await res.text();
    expect(html).toContain('<p class="error-page__status">404</p>');
    expect(messageOf(html)).toBe('Page not found.');
    expect(hasShell(html)).toBe(true);
    expect(homeLink(html)).toBe('/pages');
  });

  test('an unmatched URL for a logged-out visitor: public header, link to /', async () => {
    for (const headers of [HTML, { ...HTML, ...cookie('garbage') }]) {
      const res = await anon.get('/no-such-page/x', { headers });
      expect(res.status()).toBe(404);
      const html = await res.text();
      expect(messageOf(html)).toBe('Page not found.');
      expect(hasShell(html)).toBe(false);
      expect(hasPublicHeader(html)).toBe(true);
      expect(homeLink(html)).toBe('/');
    }
  });

  test('a missing record: the server message, same as the JSON one', async () => {
    const json = await (await anon.get('/api/pages/999999')).json();
    expect(json.statusCode).toBe(404);
    const res = await anon.get('/pages/999999/edit', { headers: { ...HTML, ...cookie(owner.token!) } });
    expect(res.status()).toBe(404);
    const html = await res.text();
    expect(messageOf(html)).toBe(json.message);
    expect(messageOf(html)).toBe('Page #999999 not found');
    expect(hasShell(html)).toBe(true);
  });

  test('a malformed id: 400 page with the server message', async () => {
    const res = await anon.get('/pages/abc/edit', { headers: { ...HTML, ...cookie(owner.token!) } });
    expect(res.status()).toBe(400);
    const html = await res.text();
    expect(html).toContain('<p class="error-page__status">400</p>');
    expect(messageOf(html)).toBe('Validation failed (numeric string is expected)');
    expect(hasShell(html)).toBe(true);
  });

  test("another user's record: 403 page with the server message, in the shell", async () => {
    const res = await anon.get(`/pages/${pageId}/edit`, { headers: { ...HTML, ...cookie(other.token!) } });
    expect(res.status()).toBe(403);
    const html = await res.text();
    expect(html).toContain('<p class="error-page__status">403</p>');
    expect(messageOf(html)).toBe('You do not have permission to modify this resource');
    expect(hasShell(html)).toBe(true);
  });

  test('a role-restricted API route: 403 JSON for a plain user', async () => {
    const res = await other.raw.put(`/api/pages/${pageId}`, { data: { title: 'nope' } });
    expect(res.status()).toBe(403);
    expect((await res.json()).statusCode).toBe(403);
  });

  test('a body-parser error (malformed JSON) is a 400 page, not a 500', async () => {
    const res = await anon.post('/pages', { headers: { ...HTML, ...cookie(owner.token!), 'content-type': 'application/json' }, data: '{bad' });
    expect(res.status()).toBe(400);
    const html = await res.text();
    expect(html).toContain('<p class="error-page__status">400</p>');
    expect(html).toContain('error-page__message');
  });

  test('a non-GET navigation to an unmatched URL is a 404 page too', async () => {
    const res = await anon.post('/no-such-page/x', { headers: HTML });
    expect(res.status()).toBe(404);
    expect(messageOf(await res.text())).toBe('Page not found.');
  });

  // ---------------------------------------------------------------- JSON stays JSON

  test('/api/*, HTMX and non-HTML clients keep the JSON error', async () => {
    for (const [label, path, headers] of [
      ['api with Accept html', '/api/pages/999999', HTML],
      ['htmx', '/pages/999999/edit', { ...HX, ...cookie(owner.token!) }],
      ['Accept */*', '/pages/999999/edit', { accept: '*/*', ...cookie(owner.token!) }],
    ] as const) {
      const res = await anon.get(path, { headers });
      expect(res.status(), label).toBe(404);
      expect(res.headers()['content-type'], label).toContain('application/json');
      expect((await res.json()).message, label).toBe('Page #999999 not found');
    }
  });

  test('an API 401 is JSON, never a redirect', async () => {
    const res = await anon.post('/api/pages', { headers: HTML, data: { title: 'x', content: 'y' }, ...NO_FOLLOW });
    expect(res.status()).toBe(401);
    expect(res.headers()['hx-redirect']).toBeUndefined();
    expect(res.headers().location).toBeUndefined();
    expect((await res.json()).message).toBe('Authentication required');
  });
});
