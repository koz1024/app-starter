import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { BASE_URL, HX, unique, userApi, type JsonClient } from '../../../../shared/tests/support/e2e';

/**
 * HTMX error feedback (web/js/app.js, web/js/error-feedback.js): a failed HTMX request tells the
 * user what went wrong. Slot-less elements get a toast, forms with `data-error-for` slots paint
 * inline, network failures toast everywhere, delete buttons navigate only on a 2xx.
 *
 * Everything here needs a real browser, and the layouts load htmx and Alpine from CDNs, so it
 * needs internet. Where a server error cannot be produced for real (a 5xx, a fixed message), the
 * response is stubbed with `page.route`; the stubbed cases say so.
 */
test.describe('htmx error feedback', { tag: '@htmx-errors' }, () => {
  const GENERIC = 'Something went wrong. Please try again.';
  const NETWORK = "Can't reach the server. Check your connection and try again.";

  let owner: JsonClient;

  const toast = (page: Page) => page.locator('.toast-region .toast:not([hidden])');
  const toastText = (page: Page) => page.locator('.toast-region .toast__text');
  /** The content of #main, without the `class=""` Alpine leaves on elements it has touched. */
  const mainHtml = async (page: Page) => (await page.locator('#main').innerHTML()).replace(/ class=""/g, '');

  /**
   * Records, across navigations of the same tab, whether a toast was ever visible (`__toastSeen`)
   * and whether a `data-error-for` slot ever held text (`__paintSeen`). "Nothing was shown" cannot be
   * read from the final page alone when the test ends on a redirect.
   */
  async function watch(page: Page) {
    await page.addInitScript(() => {
      const mark = (k: string) => {
        try { sessionStorage.setItem(k, '1'); } catch { /* storage blocked */ }
      };
      const check = () => {
        if (document.querySelector('.toast:not([hidden])')) mark('__toastSeen');
        if ([...document.querySelectorAll('[data-error-for]')].some((e) => (e.textContent ?? '').trim())) mark('__paintSeen');
      };
      new MutationObserver(check).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    });
  }
  const seen = (page: Page, key: '__toastSeen' | '__paintSeen') => page.evaluate((k) => sessionStorage.getItem(k), key);

  async function signedIn(browser: Browser, token = owner.token!): Promise<{ context: BrowserContext; page: Page }> {
    const context = await browser.newContext({ baseURL: BASE_URL });
    await context.addCookies([{ name: 'access_token', value: token, url: BASE_URL }]);
    const page = await context.newPage();
    await watch(page);
    return { context, page };
  }

  /** Answers an HTMX request of `method` to `pathname` with a stubbed response; everything else passes through. */
  async function stub(page: Page, pathname: string, status: number, body: unknown, method = 'GET', contentType = 'application/json') {
    await page.route(
      (u) => u.pathname === pathname,
      (route) => {
        const req = route.request();
        if (req.method() !== method || req.headers()['hx-request'] !== 'true') return route.continue();
        return route.fulfill({ status, contentType, body: typeof body === 'string' ? body : JSON.stringify(body) });
      },
    );
  }

  /** A fresh page owned by `owner`. */
  const newPage = () => owner.post<{ id: number; slug: string; title: string }>('/api/pages', { title: unique('Feedback page'), content: '<p>x</p>' });

  /** Opens the page's detail view and waits until htmx has wired it up. */
  async function openDetail(page: Page, slug: string) {
    await page.goto(`/pages/${slug}`);
    await expect(page.locator('#main h1')).toBeVisible();
    await page.waitForFunction(() => typeof (window as any).htmx !== 'undefined' && typeof (window as any).navigateOnSuccess === 'function');
  }

  test.beforeAll(async () => {
    owner = await userApi();
  });

  test.afterAll(async () => {
    await owner?.dispose();
  });

  // ================================================================== toasts

  test('a 404 from a link: toast with the server message, #main and URL unchanged, Dismiss closes it', async ({ browser }) => {
    const doomed = await newPage();
    const { context, page } = await signedIn(browser);
    await openDetail(page, doomed.slug);
    const before = await mainHtml(page);
    const url = page.url();
    await owner.delete(`/api/pages/${doomed.id}`);
    const server = await owner.raw.get(`/pages/${doomed.id}/edit`, { headers: HX });
    expect(server.status()).toBe(404);
    const message = (await server.json()).message;

    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(toast(page)).toBeVisible();
    await expect(toastText(page)).toHaveText(message);
    expect(message).toContain(`#${doomed.id}`);
    // Control for the `__toastSeen` recorder the "no toast" tests rely on.
    expect(await seen(page, '__toastSeen')).toBe('1');
    expect(await mainHtml(page)).toBe(before);
    expect(page.url()).toBe(url);
    // The region lives on <body>, outside #main, and exposes an accessible alert plus a Dismiss button.
    expect(await page.locator('.toast-region').evaluate((el) => el.parentElement === document.body && !el.closest('#main'))).toBe(true);
    await expect(page.locator('.toast-region .toast')).toHaveAttribute('role', 'alert');

    await page.getByRole('button', { name: 'Dismiss' }).click();
    await expect(toast(page)).toHaveCount(0);
    await context.close();
  });

  test('stubbed 5xx on a link: generic text, never the exception text, nowhere in the DOM', async ({ browser }) => {
    const target = await newPage();
    const { context, page } = await signedIn(browser);
    await openDetail(page, target.slug);
    await stub(page, `/pages/${target.id}/edit`, 500, { statusCode: 500, message: 'db exploded: select * from pages' });
    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(toastText(page)).toHaveText(GENERIC);
    expect(await page.content()).not.toContain('db exploded');
    await context.close();
  });

  test('stubbed 4xx message rules: string, first of a list, and generic for 422 {errors}, an empty message and an HTML body', async ({ browser }) => {
    const target = await newPage();
    const { context, page } = await signedIn(browser);
    await openDetail(page, target.slug);
    const path = `/pages/${target.id}/edit`;
    const cases: [number, unknown, string, string?][] = [
      [409, { message: 'Page is locked' }, 'Page is locked'],
      [400, { message: ['first problem', 'second'] }, 'first problem'],
      [422, { errors: { title: ['Required'] } }, GENERIC],
      [400, { message: '' }, GENERIC],
      [404, '<html><body>nope</body></html>', GENERIC, 'text/html'],
    ];
    for (const [status, body, expected, contentType] of cases) {
      await page.unrouteAll();
      await stub(page, path, status, body, 'GET', contentType);
      await page.getByRole('link', { name: 'Edit' }).click();
      await expect(toastText(page), `${status} ${JSON.stringify(body)}`).toHaveText(expected);
      await page.getByRole('button', { name: 'Dismiss' }).click();
    }
    await context.close();
  });

  test('the toast text is plain text: a hostile message does not inject elements (stubbed)', async ({ browser }) => {
    const target = await newPage();
    const { context, page } = await signedIn(browser);
    await openDetail(page, target.slug);
    const hostile = '<img src=x onerror="window.__pwned=1"><b>bold</b>';
    await stub(page, `/pages/${target.id}/edit`, 409, { message: hostile });
    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(toastText(page)).toHaveText(hostile);
    await expect(page.locator('.toast-region img, .toast-region b')).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined();
    await context.close();
  });

  test('401 on a link: no toast, the browser goes to the login page', async ({ browser }) => {
    const target = await newPage();
    const { context, page } = await signedIn(browser);
    await openDetail(page, target.slug);
    await context.clearCookies();
    await page.getByRole('link', { name: 'Edit' }).click();
    await page.waitForURL(/\/login\?reason=expired/);
    await expect(page.getByText('Your session has expired. Please log in again.')).toBeVisible();
    expect(await seen(page, '__toastSeen')).toBeNull();
    await context.close();
  });

  // ================================================================== delete buttons

  test('a failed delete stays and toasts (stubbed 409); a real delete goes to the list', async ({ browser }) => {
    const target = await newPage();
    const { context, page } = await signedIn(browser);
    page.on('dialog', (d) => d.accept()); // hx-confirm
    await openDetail(page, target.slug);
    await stub(page, `/pages/${target.id}`, 409, { message: 'Page is in use' }, 'DELETE');
    await page.getByRole('button', { name: 'Delete' }).click();
    await expect(toastText(page)).toHaveText('Page is in use');
    expect(new URL(page.url()).pathname).toBe(`/pages/${target.slug}`);

    await page.unrouteAll();
    await page.getByRole('button', { name: 'Delete' }).click();
    await page.waitForURL((u) => u.pathname === '/pages');
    expect((await owner.raw.get(`/api/pages/${target.id}`)).status()).toBe(404);
    await context.close();
  });

  test('401 on a delete button: no toast, no navigation to the list, the browser goes to login', async ({ browser }) => {
    const target = await newPage();
    const { context, page } = await signedIn(browser);
    page.on('dialog', (d) => d.accept());
    await openDetail(page, target.slug);
    await context.clearCookies();
    await page.getByRole('button', { name: 'Delete' }).click();
    await page.waitForURL(/\/login\?reason=expired/);
    expect(await seen(page, '__toastSeen')).toBeNull();
    expect((await owner.raw.get(`/api/pages/${target.id}`)).status()).toBe(200);
    await context.close();
  });

  // ================================================================== forms with slots

  async function openNewForm(page: Page) {
    await page.goto('/pages/new');
    await expect(page.locator('#main h1')).toHaveText('New Page');
    await page.waitForFunction(() => typeof (window as any).htmx !== 'undefined');
    // Let the server validate: drop the browser's own `required` checks.
    await page.locator('#main form [required]').evaluateAll((els) => els.forEach((el) => el.removeAttribute('required')));
  }

  test('a 422 on a form with slots is painted per field, and never toasts', async ({ browser }) => {
    const { context, page } = await signedIn(browser);
    await openNewForm(page);
    await page.locator('#content').fill('some content');
    await page.getByRole('button', { name: 'Create page' }).click();
    await expect(page.locator('[data-error-for="title"]')).not.toBeEmpty();
    await expect(page.locator('[data-error-for="content"]')).toBeEmpty();
    expect(await seen(page, '__toastSeen')).toBeNull();
    await context.close();
  });

  test('a stubbed 4xx {message} goes in the form slot, a list shows its first entry', async ({ browser }) => {
    const { context, page } = await signedIn(browser);
    await openNewForm(page);
    await page.locator('#title').fill('x');
    await page.locator('#content').fill('y');
    await stub(page, '/pages', 409, { message: 'Title is taken' }, 'POST');
    await page.getByRole('button', { name: 'Create page' }).click();
    await expect(page.locator('[data-error-for="form"]')).toHaveText('Title is taken');

    await page.unrouteAll();
    await stub(page, '/pages', 400, { message: ['first problem', 'second'] }, 'POST');
    await page.getByRole('button', { name: 'Create page' }).click();
    await expect(page.locator('[data-error-for="form"]')).toHaveText('first problem');
    expect(await seen(page, '__toastSeen')).toBeNull();
    await context.close();
  });

  test('a 5xx on a form with slots is painted inline as the generic text: no toast, no exception text (stubbed)', async ({ browser }) => {
    const { context, page } = await signedIn(browser);
    await openNewForm(page);
    await page.locator('#title').fill('x');
    await page.locator('#content').fill('y');
    await stub(page, '/pages', 500, { statusCode: 500, message: 'db exploded' }, 'POST');
    await page.getByRole('button', { name: 'Create page' }).click();
    await expect(page.locator('[data-error-for="form"]')).toHaveText(GENERIC);
    expect(await page.content()).not.toContain('db exploded');
    expect(await seen(page, '__toastSeen')).toBeNull();
    await context.close();
  });

  test('a 401 on a form with slots is not painted: the browser goes to login', async ({ browser }) => {
    const { context, page } = await signedIn(browser);
    await openNewForm(page);
    await page.locator('#title').fill('x');
    await page.locator('#content').fill('y');
    await context.clearCookies();
    await page.getByRole('button', { name: 'Create page' }).click();
    await page.waitForURL(/\/login\?reason=expired&returnTo=%2Fpages%2Fnew/);
    expect(await seen(page, '__paintSeen')).toBeNull();
    expect(await seen(page, '__toastSeen')).toBeNull();
    await context.close();
  });

  test('a successful submit clears earlier errors and navigates to the new page', async ({ browser }) => {
    const { context, page } = await signedIn(browser);
    await openNewForm(page);
    await page.getByRole('button', { name: 'Create page' }).click();
    await expect(page.locator('[data-error-for="title"]')).not.toBeEmpty();
    const title = unique('Created in browser');
    await page.locator('#title').fill(title);
    await page.locator('#content').fill('<p>hello</p>');
    await page.getByRole('button', { name: 'Create page' }).click();
    await expect(page.locator('#main h1')).toHaveText(title);
    expect(await seen(page, '__toastSeen')).toBeNull();
    await context.close();
  });

  // ================================================================== network

  test('offline: a link click toasts the network text and changes nothing', async ({ browser }) => {
    const target = await newPage();
    const { context, page } = await signedIn(browser);
    await openDetail(page, target.slug);
    const before = await mainHtml(page);
    await context.setOffline(true);
    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(toastText(page)).toHaveText(NETWORK);
    expect(await mainHtml(page)).toBe(before);
    await context.setOffline(false);
    await context.close();
  });

  test('offline: a form with slots toasts the network text and paints nothing inline', async ({ browser }) => {
    const { context, page } = await signedIn(browser);
    await openNewForm(page);
    await page.locator('#title').fill('x');
    await page.locator('#content').fill('y');
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Create page' }).click();
    await expect(toastText(page)).toHaveText(NETWORK);
    expect(await seen(page, '__paintSeen')).toBeNull();
    await context.setOffline(false);
    await context.close();
  });
});
