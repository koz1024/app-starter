import { expect, request, test, type APIRequestContext } from '@playwright/test';
import { BASE_URL, HX, mainOf, staffApi, unique, userApi, type JsonClient } from '../../../../shared/tests/support/e2e';

/**
 * The model spec. A feature has one spec, `<NNN>-<slug>.e2e.ts`, with one `test.describe` tagged
 * with its number. It builds its own data in `beforeAll` (unique names, so files can run in
 * parallel), each test name starts with the acceptance criterion it proves, and together they cover
 *   - both render paths of each page: a full page (assert on `mainOf(html)`) and an `hx-request`
 *     swap (`{ template, data }` JSON);
 *   - every role a route allows or refuses: anonymous, the owner, another user, an admin;
 *   - another owner's row on every route that takes an id;
 *   - the JSON API the same way, and one pass through a real browser.
 */
test.describe('000 bookmarks', { tag: '@000' }, () => {
  let anon: APIRequestContext;
  let owner: JsonClient;
  let other: JsonClient;
  let admin: JsonClient;
  let mine: { id: number; title: string };

  const create = (title: string) => owner.post('/api/bookmarks', { title: unique(title), url: 'https://example.com' });

  test.beforeAll(async () => {
    anon = await request.newContext({ baseURL: BASE_URL });
    [owner, other, admin] = await Promise.all([userApi(), userApi(), staffApi()]);
    mine = await create('Mine');
  });

  test.afterAll(async () => {
    for (const client of [owner, other, admin]) await client?.dispose();
    await anon?.dispose();
  });

  // ---------------------------------------------------------------- C1 create

  test('C1 create over the API: the owner is the caller, whatever the body says', async () => {
    const created = await owner.post('/api/bookmarks', { title: unique('Docs'), url: 'https://example.com', ownerId: 1 });
    expect(created).toMatchObject({ url: 'https://example.com/', description: null, pinned: false });
    expect(created.ownerId).toBe((await owner.get(`/api/bookmarks/${mine.id}`)).ownerId);
  });

  test('C1 create from the form answers with HX-Location to the new page', async () => {
    const title = unique('From the form');
    const res = await owner.raw.post('/bookmarks', { headers: HX, form: { title, url: 'https://example.com', description: '', pinned: 'true' } });
    expect(res.status()).toBe(200);
    const { path } = JSON.parse(res.headers()['hx-location']);
    expect(path).toMatch(/^\/bookmarks\/\d+$/);
    expect(await owner.get(`/api${path}`)).toMatchObject({ title, description: null, pinned: true });
  });

  test('C1 create validates: 422 per field on the form, 400 on the API and for a broken rule', async () => {
    const form = await owner.raw.post('/bookmarks', { headers: HX, form: { title: '' } });
    expect(form.status()).toBe(422);
    expect(Object.keys((await form.json()).errors).sort()).toEqual(['title', 'url']);
    expect((await owner.raw.post('/api/bookmarks', { data: { title: '' } })).status()).toBe(400);
    const rule = await owner.raw.post('/bookmarks', { headers: HX, form: { title: 'x', url: 'javascript:alert(1)' } });
    expect(rule.status()).toBe(400);
    expect((await rule.json()).message).toContain('http');
  });

  test('C1 a session is needed: 401 on the API, the login page on the web', async () => {
    expect((await anon.post('/api/bookmarks', { data: {} })).status()).toBe(401);
    const web = await anon.get('/bookmarks/new', { headers: { accept: 'text/html' }, maxRedirects: 0 });
    expect(web.status()).toBe(302);
    expect(web.headers().location).toContain('/login?reason=expired');
  });

  // ---------------------------------------------------------------- C2 read

  test('C2 the list shows only the own bookmarks, on both render paths', async () => {
    expect(mainOf(await (await owner.raw.get('/bookmarks')).text())).toContain(mine.title);
    const { template, data } = await (await other.raw.get('/bookmarks', { headers: HX })).json();
    expect(template).toContain('<h1>Bookmarks</h1>');
    expect(data.bookmarks).toEqual([]);
  });

  test('C2 the detail and edit pages render on both paths', async () => {
    for (const path of [`/bookmarks/${mine.id}`, `/bookmarks/${mine.id}/edit`]) {
      expect(mainOf(await (await owner.raw.get(path)).text())).toContain(mine.title);
      expect((await (await owner.raw.get(path, { headers: HX })).json()).data.bookmark.id).toBe(mine.id);
    }
  });

  test('C2 search finds by title, within the owner', async () => {
    const search = async (client: JsonClient) =>
      (await (await client.raw.get(`/bookmarks/search?q=${mine.title}`, { headers: HX })).json()).data.bookmarks.map((b: { id: number }) => b.id);
    expect(await search(owner)).toEqual([mine.id]);
    expect(await search(other)).toEqual([]);
  });

  // ---------------------------------------------------------------- C3 change and delete

  test('C3 an update leaves the fields it does not mention alone, and a blank one is cleared', async () => {
    const b = await create('Update');
    await owner.put(`/api/bookmarks/${b.id}`, { description: 'note', pinned: true });
    await owner.raw.put(`/bookmarks/${b.id}`, { headers: HX, form: { title: b.title } });
    expect(await owner.get(`/api/bookmarks/${b.id}`)).toMatchObject({ description: 'note', pinned: true });
    await owner.raw.put(`/bookmarks/${b.id}`, { headers: HX, form: { description: '', pinned: 'false' } });
    expect(await owner.get(`/api/bookmarks/${b.id}`)).toMatchObject({ title: b.title, description: null, pinned: false });
  });

  test("C3 another owner's bookmark is a 404 on every route; an admin reaches it", async () => {
    const statuses = await Promise.all([
      other.raw.get(`/bookmarks/${mine.id}`, { headers: HX }),
      other.raw.get(`/bookmarks/${mine.id}/edit`, { headers: HX }),
      other.raw.put(`/bookmarks/${mine.id}`, { headers: HX, form: { title: 'hijack' } }),
      other.raw.delete(`/bookmarks/${mine.id}`, { headers: HX }),
      other.raw.get(`/api/bookmarks/${mine.id}`),
      other.raw.put(`/api/bookmarks/${mine.id}`, { data: { title: 'hijack' } }),
      other.raw.delete(`/api/bookmarks/${mine.id}`),
    ].map(async (r) => (await r).status()));
    expect(statuses).toEqual(Array(7).fill(404));
    expect((await admin.get(`/api/bookmarks/${mine.id}`)).title).toBe(mine.title);
  });

  test('C3 delete: 200 and empty on the web, 204 on the API, then a 404', async () => {
    const [a, b] = [await create('Web'), await create('Api')];
    const web = await owner.raw.delete(`/bookmarks/${a.id}`, { headers: HX });
    expect([web.status(), await web.text()]).toEqual([200, '']);
    expect((await owner.raw.delete(`/api/bookmarks/${b.id}`)).status()).toBe(204);
    for (const { id } of [a, b]) expect((await owner.raw.get(`/api/bookmarks/${id}`)).status()).toBe(404);
  });

  // ---------------------------------------------------------------- C4 browser

  test('C4 in a browser: create, edit, then delete from the detail page', async ({ browser }) => {
    const context = await browser.newContext({ baseURL: BASE_URL });
    await context.addCookies([{ name: 'access_token', value: owner.token!, url: BASE_URL }]);
    const page = await context.newPage();
    const title = unique('Browser');

    await page.goto('/bookmarks');
    await page.getByRole('link', { name: '+ New bookmark' }).click();
    await page.getByLabel('Title').fill(title);
    await page.getByLabel('Address').fill('https://example.com');
    await page.getByRole('button', { name: 'Create bookmark' }).click();
    await expect(page.locator('#main h1')).toHaveText(title);

    await page.getByRole('link', { name: 'Edit' }).click();
    await page.getByLabel('Pinned').check();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.locator('#main .detail-meta')).toContainText('Pinned');

    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Delete' }).click();
    await expect(page.locator('#main h1')).toHaveText('Bookmarks');
    await expect(page.locator('#main')).not.toContainText(title);
    await context.close();
  });
});
