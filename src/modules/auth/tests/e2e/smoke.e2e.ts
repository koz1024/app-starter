import { test, expect, request } from '@playwright/test';
import { BASE_URL, HX, mainOf, staffApi, userApi } from '../../../../shared/tests/support/e2e';

/**
 * Smoke: the app boots, the seeded admin and a new user can sign in, and the pages render on both
 * paths. It asserts nothing about any one feature, so a failure here after a change means the
 * change broke something basic.
 */
test.describe('smoke', { tag: '@smoke' }, () => {
  test('a wrong password is refused, the seeded admin gets a token', async () => {
    const anon = await request.newContext({ baseURL: BASE_URL });
    const wrong = await anon.post('/api/auth/login', { data: { email: 'admin@example.com', password: 'definitely-wrong' } });
    expect(wrong.status()).toBe(401);
    await anon.dispose();
    const staff = await staffApi(); // throws unless the seeded login works
    await staff.dispose();
  });

  test('a new user can register and log in', async () => {
    const user = await userApi(); // throws unless register + login work
    await user.dispose();
  });

  test('registering with an invalid or a taken email is refused, over JSON and on the page', async () => {
    const user = await userApi();
    const anon = await request.newContext({ baseURL: BASE_URL });
    for (const [email, status, text] of [['nope', 400, 'Invalid email address: nope'], [user.email, 409, 'Email already registered']] as const) {
      const api = await anon.post('/api/auth/register', { data: { email, password: 'password-123' } });
      expect(api.status(), email).toBe(status);
      expect((await api.json()).message).toBe(text);
      const page = await anon.post('/register', { form: { email, password: 'password-123' } });
      expect(mainOf(await page.text())).toContain(text);
    }
    await anon.dispose();
    await user.dispose();
  });

  test('the public pages render without a session, in the public header', async () => {
    const anon = await request.newContext({ baseURL: BASE_URL });
    for (const [path, heading] of [['/login', 'Login'], ['/register', 'Create account'], ['/pages', 'Pages']]) {
      const res = await anon.get(path);
      expect(res.status(), path).toBe(200);
      const html = await res.text();
      expect(mainOf(html), path).toContain(`<h1>${heading}</h1>`);
      expect(html, path).toContain('<header class="public-header">');
      expect(html, path).not.toContain('<aside class="sidebar"');
    }
    await anon.dispose();
  });

  test('pages that need a session redirect to login without one', async () => {
    const anon = await request.newContext({ baseURL: BASE_URL });
    const res = await anon.get('/pages/new', { headers: { accept: 'text/html' }, maxRedirects: 0 });
    expect(res.status()).toBe(302);
    expect(res.headers().location).toBe('/login?reason=expired&returnTo=%2Fpages%2Fnew');
    await anon.dispose();
  });

  test('a logged-in user gets the shell, and pages render on both paths', async () => {
    const user = await userApi();
    for (const [path, heading] of [['/pages', 'Pages'], ['/pages/new', 'New Page']]) {
      const full = await user.raw.get(path);
      expect(full.status(), `${path} (full page)`).toBe(200);
      const html = await full.text();
      expect(mainOf(html)).toContain(`<h1>${heading}</h1>`);
      expect(html).toContain('<aside class="sidebar"');
      expect(html).toContain(user.email);
      const partial = await user.raw.get(path, { headers: HX });
      expect(partial.status(), `${path} (hx-request)`).toBe(200);
      const body = await partial.json();
      expect(body.template).toContain(`<h1>${heading}</h1>`);
      expect(body.data.user.email).toBe(user.email);
    }
    await user.dispose();
  });

  test('the client loads the partials it needs for the hx-request path', async () => {
    const anon = await request.newContext({ baseURL: BASE_URL });
    const res = await anon.get('/_partials');
    expect(res.status()).toBe(200);
    expect(Object.keys(await res.json())).toEqual(expect.arrayContaining(['nav', 'flash']));
    await anon.dispose();
  });
});
