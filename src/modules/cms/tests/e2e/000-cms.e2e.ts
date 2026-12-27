import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { BASE_URL, HX, mainOf, staffApi, unique, userApi, type JsonClient } from '../../../../shared/tests/support/e2e';

/** Feature 000 (docs/app/features/000-cms.md): pages anyone can read and their authors manage. */
test.describe('000 cms pages', { tag: '@000' }, () => {
  let anon: APIRequestContext;
  let owner: JsonClient;
  let other: JsonClient;
  let admin: JsonClient;
  let draft: { id: number; slug: string; title: string };
  let published: { id: number; slug: string; title: string };

  test.beforeAll(async () => {
    anon = await request.newContext({ baseURL: BASE_URL });
    owner = await userApi();
    other = await userApi();
    admin = await staffApi();
    draft = await owner.post('/api/pages', { title: unique('Draft page'), content: '<p>draft body</p>' });
    published = await owner.post('/api/pages', { title: unique('Published page'), content: '<p>public body</p>', published: true });
  });

  test.afterAll(async () => {
    for (const c of [owner, other, admin]) await c?.dispose();
    await anon?.dispose();
  });

  // ---------------------------------------------------------------- C1 create

  test('C1 create over the API: the author is the caller, the slug comes from the title', async () => {
    const title = unique('Hello World');
    const page = await owner.post('/api/pages', { title, content: 'x' });
    expect(page.title).toBe(title);
    expect(page.slug).toBe(title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
    expect(page.published).toBe(false);
    expect(page.authorId).not.toBeUndefined();
    // The author cannot be chosen by the client.
    const spoofed = await owner.post('/api/pages', { title: unique('Spoof'), content: 'x', authorId: 1 });
    expect(spoofed.authorId).toBe(page.authorId);
  });

  test('C1 page HTML is cleaned when it is saved: no script or handler reaches a reader', async ({ page }) => {
    const dirty = '<p onclick="window.hacked=1">safe text</p><img src="x" onerror="window.hacked=1"><script>window.hacked=1</script>';
    const created = await owner.post('/api/pages', { title: unique('Dirty'), content: dirty, published: true });
    await page.goto(`/pages/${created.slug}`);
    await expect(page.getByText('safe text')).toBeVisible();
    await page.getByText('safe text').click();
    expect(await page.evaluate(() => (window as any).hacked)).toBeUndefined();
    const updated = await owner.put(`/api/pages/${created.id}`, { content: dirty });
    expect(updated.content).not.toMatch(/script|onclick|onerror/);
  });

  test('C1 create needs a session: 401 on the API, a login redirect on the web', async () => {
    const api = await anon.post('/api/pages', { data: { title: 'x', content: 'y' } });
    expect(api.status()).toBe(401);
    const web = await anon.get('/pages/new', { headers: { accept: 'text/html' }, maxRedirects: 0 });
    expect(web.status()).toBe(302);
    expect(web.headers().location).toContain('/login?reason=expired');
  });

  test('C1 create validates: 400 on the API, 422 with field errors on the web form', async () => {
    const api = await owner.raw.post('/api/pages', { data: { title: '', content: 'y' } });
    expect(api.status()).toBe(400);
    const web = await owner.raw.post('/pages', { headers: HX, form: { title: '', content: '' } });
    expect(web.status()).toBe(422);
    const { errors } = await web.json();
    expect(Object.keys(errors).sort()).toEqual(['content', 'title']);
  });

  test('C1 a web create answers with HX-Location to the new page', async () => {
    const title = unique('Web created');
    const res = await owner.raw.post('/pages', { headers: HX, form: { title, content: 'z', published: 'on' } });
    expect(res.status()).toBe(200);
    const location = JSON.parse(res.headers()['hx-location']);
    expect(location).toMatchObject({ target: '#main', swap: 'innerHTML' });
    expect(location.path).toMatch(/^\/pages\/[a-z0-9-]+$/);
    const detail = await anon.get(location.path);
    expect(mainOf(await detail.text())).toContain(`<h1>${title}</h1>`);
  });

  // ---------------------------------------------------------------- C2 read

  test('C2 the list is public and renders on both render paths', async () => {
    const full = await anon.get('/pages');
    expect(full.status()).toBe(200);
    expect(mainOf(await full.text())).toContain('<h1>Pages</h1>');
    const partial = await anon.get('/pages', { headers: HX });
    const body = await partial.json();
    expect(body.template).toContain('<h1>Pages</h1>');
    expect(Array.isArray(body.data.pages)).toBe(true);
    expect(body.data.user).toBeNull();
  });

  test('C2 the detail is public by slug and renders on both render paths', async () => {
    const full = await anon.get(`/pages/${published.slug}`);
    expect(full.status()).toBe(200);
    const main = mainOf(await full.text());
    expect(main).toContain(`<h1>${published.title}</h1>`);
    expect(main).toContain('<p>public body</p>');
    const partial = await anon.get(`/pages/${published.slug}`, { headers: HX });
    expect((await partial.json()).data.page.id).toBe(published.id);
  });

  test('C2 an unknown slug is a 404', async () => {
    const res = await anon.get(`/pages/${unique('missing')}`, { headers: HX });
    expect(res.status()).toBe(404);
  });

  test('C2 search finds by title on both paths', async () => {
    const needle = published.title.slice(0, 12);
    const partial = await anon.get(`/pages/search?q=${encodeURIComponent(needle)}`, { headers: HX });
    const { data } = await partial.json();
    expect(data.query).toBe(needle);
    expect(data.pages.map((p: { id: number }) => p.id)).toContain(published.id);
    const full = await anon.get(`/pages/search?q=${encodeURIComponent(needle)}`);
    expect(mainOf(await full.text())).toContain(published.title);
  });

  test('C2 edit controls show only to the owner and an admin', async () => {
    const canEdit = async (client: JsonClient | APIRequestContext) => {
      const raw = 'raw' in client ? client.raw : client;
      const res = await raw.get(`/pages/${published.slug}`, { headers: HX });
      return (await res.json()).data.canEdit;
    };
    expect(await canEdit(owner)).toBe(true);
    expect(await canEdit(admin)).toBe(true);
    expect(await canEdit(other)).toBe(false);
    expect(await canEdit(anon)).toBe(false);
  });

  // ---------------------------------------------------------------- C3 update

  test('C3 the owner updates over the API and the web form', async () => {
    const api = await owner.put(`/api/pages/${draft.id}`, { title: `${draft.title} v2` });
    expect(api.title).toBe(`${draft.title} v2`);
    const web = await owner.raw.put(`/pages/${draft.id}`, { headers: HX, form: { title: `${draft.title} v3`, published: 'true' } });
    expect(web.status()).toBe(200);
    expect(JSON.parse(web.headers()['hx-location']).path).toBe(`/pages/${draft.slug}`);
    const after = await owner.get(`/api/pages/${draft.id}`);
    expect(after.title).toBe(`${draft.title} v3`);
    expect(after.published).toBe(true);
  });

  test('C3 the edit form renders for the owner on both paths', async () => {
    const full = await owner.raw.get(`/pages/${draft.id}/edit`);
    expect(full.status()).toBe(200);
    expect(mainOf(await full.text())).toContain('<h1>Edit Page</h1>');
    const partial = await owner.raw.get(`/pages/${draft.id}/edit`, { headers: HX });
    expect((await partial.json()).data.page.id).toBe(draft.id);
  });

  test('C3 another user cannot edit: 403 on the form, the web update and the API update', async () => {
    expect((await other.raw.get(`/pages/${draft.id}/edit`, { headers: HX })).status()).toBe(403);
    expect((await other.raw.put(`/pages/${draft.id}`, { headers: HX, form: { title: 'hijack' } })).status()).toBe(403);
    expect((await other.raw.put(`/api/pages/${draft.id}`, { data: { title: 'hijack' } })).status()).toBe(403);
    expect((await owner.get(`/api/pages/${draft.id}`)).title).not.toBe('hijack');
  });

  test('C3 an admin can edit any page', async () => {
    const res = await admin.put(`/api/pages/${published.id}`, { content: '<p>admin edit</p>' });
    expect(res.content).toBe('<p>admin edit</p>');
  });

  test('C3 anonymous update is 401', async () => {
    expect((await anon.put(`/api/pages/${draft.id}`, { data: { title: 'x' } })).status()).toBe(401);
  });

  // ---------------------------------------------------------------- C4 delete

  test('C4 another user cannot delete: 403 on the web and the API, the page survives', async () => {
    const victim = await owner.post('/api/pages', { title: unique('Victim'), content: 'x' });
    expect((await other.raw.delete(`/pages/${victim.id}`, { headers: HX })).status()).toBe(403);
    expect((await other.raw.delete(`/api/pages/${victim.id}`)).status()).toBe(403);
    expect((await anon.get(`/api/pages/${victim.id}`)).status()).toBe(200);
  });

  test('C4 the owner deletes over the web (200, empty) and the API (204); the page is gone', async () => {
    const a = await owner.post('/api/pages', { title: unique('Delete web'), content: 'x' });
    const web = await owner.raw.delete(`/pages/${a.id}`, { headers: HX });
    expect(web.status()).toBe(200);
    expect(await web.text()).toBe('');
    expect((await anon.get(`/api/pages/${a.id}`)).status()).toBe(404);

    const b = await owner.post('/api/pages', { title: unique('Delete api'), content: 'x' });
    expect((await owner.raw.delete(`/api/pages/${b.id}`)).status()).toBe(204);
    expect((await anon.get(`/api/pages/${b.id}`)).status()).toBe(404);
  });

  test('C4 a deleted page is gone from the list and search, and a second delete is a 404', async () => {
    const c = await owner.post('/api/pages', { title: unique('Soft deleted'), content: 'x' });
    await owner.delete(`/api/pages/${c.id}`);
    const { data } = await (await anon.get(`/pages/search?q=${encodeURIComponent(c.title)}`, { headers: HX })).json();
    expect(data.pages).toEqual([]);
    expect((await owner.raw.delete(`/api/pages/${c.id}`)).status()).toBe(404);
  });

  // ---------------------------------------------------------------- C5 browser

  test('C5 in a browser: the owner opens a page from the list, edits it and lands on the detail', async ({ browser }) => {
    const context = await browser.newContext({ baseURL: BASE_URL });
    await context.addCookies([{ name: 'access_token', value: owner.token!, url: BASE_URL }]);
    const page = await context.newPage();
    const target = await owner.post('/api/pages', { title: unique('Browser page'), content: '<p>before</p>' });

    await page.goto(`/pages/search?q=${encodeURIComponent(target.title)}`);
    await page.getByRole('link', { name: target.title }).click();
    await expect(page.locator('#main h1')).toHaveText(target.title);
    expect(new URL(page.url()).pathname).toBe(`/pages/${target.slug}`);
    await expect(page.locator('#breadcrumbs')).toContainText('Pages');

    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(page.locator('#main h1')).toHaveText('Edit Page');
    await page.locator('#content').fill('<p>after</p>');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.locator('#main h1')).toHaveText(target.title);
    await expect(page.locator('#main article')).toContainText('after');
    await context.close();
  });
});
