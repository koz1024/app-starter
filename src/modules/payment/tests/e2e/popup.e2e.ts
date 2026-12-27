import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { BASE_URL, unique, userApi, type JsonClient } from '../../../../shared/tests/support/e2e';

/**
 * The shared popup (`<dialog id="popup">`) and the app's own confirmation dialog.
 *
 * Browser behaviour only, and the layout loads htmx and Alpine from CDNs, so this needs internet.
 * No screen opens in a popup yet, so openers are inserted into `#main` with `page.evaluate`.
 * Real pages: `/providers/new` (422s, a real save, the same address as a full page) and
 * `/providers/:id` (a real `hx-confirm`). Everything else is stubbed with `page.route`
 * (`{ template, data }` for GETs, headers for saves), as htmx-error-feedback.e2e.ts does.
 */
test.describe('popup windows', { tag: '@popup' }, () => {
  const GENERIC = 'Something went wrong. Please try again.';
  const NETWORK = "Can't reach the server. Check your connection and try again.";

  let owner: JsonClient;
  const contexts: BrowserContext[] = [];
  /** Every native dialog (alert, confirm, beforeunload) any page of the running test raised. */
  let natives: string[] = [];

  test.beforeAll(async () => {
    owner = await userApi();
  });
  test.afterAll(async () => {
    await owner?.dispose();
  });
  test.beforeEach(() => {
    natives = [];
  });
  test.afterEach(async () => {
    expect(natives, 'no native dialog may appear').toEqual([]);
    await Promise.all(contexts.splice(0).map((c) => c.close().catch(() => undefined)));
  });

  // ------------------------------------------------------------------ helpers

  /** A signed-in page on `path` with htmx, the popup and the confirm dialog wired up. */
  async function start(browser: Browser, path = '/providers', token = owner.token!): Promise<Page> {
    const context = await browser.newContext({ baseURL: BASE_URL });
    contexts.push(context);
    await context.addCookies([{ name: 'access_token', value: token, url: BASE_URL }]);
    const page = await context.newPage();
    page.on('dialog', (d) => {
      natives.push(`${d.type()}: ${d.message()}`);
      void d.dismiss();
    });
    await page.goto(path);
    await ready(page);
    await page.evaluate(() => { (window as any).__marker = 'page-behind'; });
    return page;
  }
  async function ready(page: Page) {
    await page.waitForFunction(() => {
      const w = window as any;
      return w.htmx && w.popup && w.confirmDialog && w.toast && w.hybridRender;
    });
  }

  interface Stub {
    method?: string;
    status?: number;
    /** GET: a Handlebars template and the page title; other verbs: the body. */
    template?: string;
    title?: string;
    body?: unknown;
    headers?: Record<string, string>;
    delayMs?: number;
    abort?: boolean;
    count: number;
    bodies: string[];
  }
  /** Answers HTMX requests of `method` to `pathname` with a stub; everything else passes through. `count` and `bodies` record the hits. */
  async function stub(page: Page, pathname: string, o: Partial<Stub> = {}): Promise<Stub> {
    const s: Stub = { method: 'GET', status: 200, template: '', count: 0, bodies: [], ...o };
    await page.route(
      (u) => u.pathname === pathname,
      async (route) => {
        const req = route.request();
        if (req.method() !== s.method || req.headers()['hx-request'] !== 'true') return route.continue();
        s.count++;
        s.bodies.push(req.postData() ?? '');
        if (s.delayMs) await new Promise((r) => setTimeout(r, s.delayMs));
        if (s.abort) return route.abort('failed');
        const isGet = s.method === 'GET';
        const body = isGet
          ? JSON.stringify({ template: s.template, data: { pageTitle: s.title ?? 'Stub page' } })
          : typeof s.body === 'string' ? s.body : JSON.stringify(s.body ?? {});
        return route.fulfill({ status: s.status, contentType: 'application/json', headers: s.headers ?? {}, body });
      },
    );
    return s;
  }

  const SAVED = (message?: string, events: string[] = []) => ({
    'HX-Location': JSON.stringify({ path: '/stub/done', target: '#main', swap: 'innerHTML' }),
    'HX-Trigger': JSON.stringify({ 'app:saved': message ? { message } : {}, ...Object.fromEntries(events.map((e) => [e, {}])) }),
  });

  /** A form that counts as changed once `#f-in` is edited. */
  const FORM = (action = '/stub/save', verb = 'post') =>
    `<form id="f" class="form" hx-${verb}="${action}" hx-swap="none">` +
    '<p class="form-error" data-error-for="form"></p>' +
    '<div class="form-group"><label for="f-in">Field</label><input id="f-in" name="a" value="start" /><p class="form-error" data-error-for="a"></p></div>' +
    '<button type="submit" class="btn btn--primary" id="f-save">Save</button>' +
    '<a id="f-cancel" class="btn btn--ghost" href="/stub/a" data-popup-close>Cancel</a></form>';

  /** Adds a fixed opener to `#main` and clicks it. */
  async function openVia(page: Page, path: string, kind: 'a' | 'button' = 'a', waitSettled = true) {
    await page.evaluate(
      ([p, k]) => {
        document.getElementById('op')?.remove();
        const el = document.createElement(k);
        el.id = 'op';
        el.textContent = 'Open it';
        el.setAttribute('style', 'position:fixed;top:8px;right:8px;z-index:99999;background:#fff;padding:4px');
        if (k === 'a') { el.setAttribute('href', p); el.setAttribute('data-popup', ''); }
        else { el.setAttribute('type', 'button'); el.setAttribute('data-popup', p); }
        document.getElementById('main')!.append(el);
      },
      [path, kind] as const,
    );
    await page.locator('#op').click();
    if (waitSettled) await settled(page);
  }
  /** Waits until the popup finished loading (htmx settled), so typing can't race the recording of the form's values. */
  async function settled(page: Page) {
    await page.waitForFunction(() => {
      const t = document.getElementById('popup-title')!.textContent;
      const b = document.getElementById('popup-body')!;
      return (document.getElementById('popup') as HTMLDialogElement).open && t !== '' && t !== 'Loading…' && !b.hasAttribute('aria-busy') && !b.querySelector('.htmx-added, .htmx-settling, .htmx-swapping');
    });
  }

  const popup = (page: Page) => page.locator('#popup');
  const body = (page: Page) => page.locator('#popup-body');
  const title = (page: Page) => page.locator('#popup-title');
  const confirmBox = (page: Page) => page.locator('#confirm-dialog');
  const toastIn = (page: Page) => page.locator('.toast-region .toast:not([hidden])');
  const path = (page: Page) => page.evaluate(() => location.pathname + location.search);
  const marker = (page: Page) => page.evaluate(() => (window as any).__marker ?? null);
  const focusInside = (page: Page, sel: string) => page.evaluate((s) => !!document.activeElement?.closest(s), sel);

  async function expectClosed(page: Page) {
    await expect(popup(page)).toBeHidden();
    await expect(body(page)).toBeEmpty();
  }
  /** Opens `/providers/new` and types into the name field, so the form counts as changed. */
  async function openDirtyProviderForm(page: Page) {
    await openVia(page, '/providers/new');
    await expect(popup(page)).toBeVisible();
    await expect(body(page).locator('form')).toBeVisible();
    await body(page).locator('#name').fill('typed by hand');
  }
  const discardQuestion = async (page: Page) => {
    await expect(confirmBox(page)).toBeVisible();
    await expect(page.locator('#confirm-question')).toHaveText('Discard changes?');
    await expect(confirmBox(page).locator('[data-confirm="yes"]')).toHaveText('Discard');
    await expect(confirmBox(page).locator('[data-confirm="no"]')).toHaveText('Keep editing');
  };

  // ================================================================== C1 any link or button opens a page

  test('C1 a data-popup link opens the page in the popup and leaves the address alone; the same address opened directly is the full page', async ({ browser }) => {
    const page = await start(browser);
    await openVia(page, '/providers/new');
    await expect(popup(page)).toBeVisible();
    await expect(body(page).locator('form[hx-post="/providers"]')).toBeVisible();
    await expect(title(page)).toHaveText(/New Provider/);
    expect(await path(page)).toBe('/providers');
    expect(await marker(page)).toBe('page-behind'); // the page was not reloaded

    // the same address in a fresh tab: a full page, no popup
    const other = await start(browser, '/providers/new');
    await expect(other.locator('#main h1')).toHaveText('New Provider');
    await expect(popup(other)).toBeHidden();
    await expect(other.locator('#popup-body')).toBeEmpty();
    expect(await path(other)).toBe('/providers/new');
  });

  test('C1 a data-popup button opens its path too', async ({ browser }) => {
    const page = await start(browser);
    await openVia(page, '/providers/new', 'button');
    await expect(popup(page)).toBeVisible();
    await expect(body(page).locator('form[hx-post="/providers"]')).toBeVisible();
    expect(await path(page)).toBe('/providers');
  });

  test('C1 Ctrl, Cmd, Shift and middle clicks are left to the browser (the full page); a plain click is taken over', async ({ browser }) => {
    const page = await start(browser);
    await page.evaluate(() => {
      const a = document.createElement('a');
      a.id = 'op';
      a.href = '/providers/new';
      a.setAttribute('data-popup', '');
      a.textContent = 'x';
      a.setAttribute('style', 'position:fixed;top:8px;right:8px;z-index:99999;background:#fff;padding:4px');
      document.getElementById('main')!.append(a);
    });
    // Read `defaultPrevented` after the popup's own listener ran, then cancel the navigation ourselves.
    const prevented = (init: { type?: string; button?: number; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }): Promise<boolean> =>
      page.evaluate((i: any) => new Promise<boolean>((resolve) => {
        const h = (e: Event) => { document.removeEventListener(e.type, h); resolve(e.defaultPrevented); e.preventDefault(); };
        const type = i.type ?? 'click';
        document.addEventListener(type, h);
        document.getElementById('op')!.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...i }));
      }), init);
    expect(await prevented({ ctrlKey: true })).toBe(false);
    expect(await prevented({ metaKey: true })).toBe(false);
    expect(await prevented({ shiftKey: true })).toBe(false);
    expect(await prevented({ type: 'auxclick', button: 1 })).toBe(false);
    await expect(popup(page)).toBeHidden();
    // control: a plain click is taken over by the popup
    await page.locator('#op').click();
    await expect(popup(page)).toBeVisible();
  });

  // ================================================================== C2 title, loading, Open as page, closing, failed loads

  test('C2 the popup shows a loading state, then the page title and an "Open as page" link', async ({ browser }) => {
    const page = await start(browser);
    await stub(page, '/stub/slow', { template: '<h1>Heading</h1><p id="c">content</p>', title: 'Slow page', delayMs: 700 });
    await openVia(page, '/stub/slow', 'a', false);
    await expect(title(page)).toHaveText('Loading…');
    await expect(body(page)).toHaveAttribute('aria-busy', 'true');
    await expect(popup(page)).toHaveClass(/popup--loading/);
    await expect(body(page).locator('#c')).toBeVisible();
    await expect(title(page)).toHaveText('Slow page');
    await expect(body(page)).not.toHaveAttribute('aria-busy', 'true');
    await expect(popup(page)).not.toHaveClass(/popup--loading/);
    const link = page.locator('#popup-page');
    await expect(link).toHaveText('Open as page');
    await expect(link).toHaveAttribute('href', '/stub/slow');
  });

  test('C2 without a pageTitle the popup title is the first h1 of the content', async ({ browser }) => {
    const page = await start(browser);
    await page.route((u) => u.pathname === '/stub/h1', (route) =>
      route.request().headers()['hx-request'] === 'true'
        ? route.fulfill({ contentType: 'application/json', body: JSON.stringify({ template: '<h1>From the h1</h1>', data: { x: 1 } }) })
        : route.continue());
    await openVia(page, '/stub/h1');
    await expect(title(page)).toHaveText('From the h1');
  });

  test('C2 "Open as page" goes to the full page, and Back returns to the page behind', async ({ browser }) => {
    const page = await start(browser);
    await openVia(page, '/providers/new');
    await expect(body(page).locator('form')).toBeVisible();
    await page.locator('#popup-page').click();
    await page.waitForURL((u) => u.pathname === '/providers/new');
    await expect(page.locator('#main h1')).toHaveText('New Provider');
    await expect(popup(page)).toBeHidden();
    await page.goBack();
    await page.waitForURL((u) => u.pathname === '/providers');
    await expect(popup(page)).toBeHidden();
  });

  test('C2 the close button, Escape and a click outside close the popup; selecting text past the edge does not', async ({ browser }) => {
    const page = await start(browser);
    await stub(page, '/stub/a', { template: '<h1>Alpha</h1><p id="txt">some text to select</p>', title: 'Alpha' });

    await openVia(page, '/stub/a');
    await expect(title(page)).toHaveText('Alpha');
    await page.locator('#popup-close').click();
    await expectClosed(page);
    expect(await path(page)).toBe('/providers');

    await openVia(page, '/stub/a');
    await expect(title(page)).toHaveText('Alpha');
    await page.keyboard.press('Escape');
    await expectClosed(page);
    expect(await path(page)).toBe('/providers');

    await openVia(page, '/stub/a');
    await expect(title(page)).toHaveText('Alpha');
    // press inside the frame, release on the backdrop: a text selection, not a click outside
    const box = (await body(page).locator('#txt').boundingBox())!;
    await page.mouse.move(box.x + 5, box.y + 5);
    await page.mouse.down();
    await page.mouse.move(4, 4);
    await page.mouse.up();
    await expect(popup(page)).toBeVisible();
    // a real click outside
    await page.mouse.click(4, 4);
    await expectClosed(page);
    expect(await path(page)).toBe('/providers');
  });

  test('C2 a failed load shows the reason and "Try again", which loads it; Close and "Open as page" still work', async ({ browser }) => {
    const page = await start(browser);
    // the first load answers 500, the next ones succeed
    const s = { count: 0, template: '<h1>Recovered</h1><p id="ok">all good</p>', title: 'Recovered' };
    await page.route((u) => u.pathname === '/stub/flaky', (route) => {
      if (route.request().headers()['hx-request'] !== 'true') return route.continue();
      s.count++;
      if (s.count === 1) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'boom' }) });
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ template: s.template, data: { pageTitle: s.title } }) });
    });
    await openVia(page, '/stub/flaky');
    await expect(body(page).locator('.popup__error')).toHaveText(GENERIC);
    await expect(title(page)).toHaveText('Error');
    await expect(toastIn(page)).toHaveCount(0);
    await expect(page.locator('#popup-page')).toHaveAttribute('href', '/stub/flaky');
    await expect(body(page).getByRole('button', { name: 'Try again' })).toBeVisible();
    await body(page).getByRole('button', { name: 'Try again' }).click();
    await expect(body(page).locator('#ok')).toBeVisible();
    await expect(title(page)).toHaveText('Recovered');
    expect(s.count).toBe(2);
    await page.locator('#popup-close').click();
    await expectClosed(page);
  });

  test('C2 a network failure and a real 404 are shown in the popup, not as a toast', async ({ browser }) => {
    const page = await start(browser);
    await stub(page, '/stub/down', { abort: true });
    await openVia(page, '/stub/down');
    await expect(body(page).locator('.popup__error')).toHaveText(NETWORK);
    await expect(toastIn(page)).toHaveCount(0);
    await page.locator('#popup-close').click();
    await expectClosed(page);

    await openVia(page, '/providers/99999999');
    await expect(body(page).locator('.popup__error')).toBeVisible();
    await expect(body(page).locator('.popup__error')).not.toBeEmpty();
    await expect(title(page)).toHaveText('Error');
    await expect(body(page).getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(toastIn(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expectClosed(page);
  });

  // ================================================================== C3 unsaved input is never dropped silently

  for (const how of ['the close button', 'Escape', 'a click outside'] as const) {
    test(`C3 closing with changed input by ${how} asks "Discard changes?"; Keep editing keeps it, Discard closes`, async ({ browser }) => {
      const page = await start(browser);
      await openDirtyProviderForm(page);
      const close = async () => {
        if (how === 'the close button') await page.locator('#popup-close').click();
        else if (how === 'Escape') await page.keyboard.press('Escape');
        else await page.mouse.click(4, 4);
      };
      await close();
      await discardQuestion(page);
      expect(await focusInside(page, '#confirm-dialog'), 'focus is in the question').toBe(true);
      await confirmBox(page).locator('[data-confirm="no"]').click();
      await expect(confirmBox(page)).toBeHidden();
      await expect(popup(page)).toBeVisible();
      await expect(body(page).locator('#name')).toHaveValue('typed by hand');
      expect(await focusInside(page, '#popup'), 'focus is back in the popup').toBe(true);

      await close(); // asks again
      await discardQuestion(page);
      await confirmBox(page).locator('[data-confirm="yes"]').click();
      await expectClosed(page);
      expect(await path(page)).toBe('/providers');
    });
  }

  test('C3 the form\'s Cancel link asks first (a GET to #main leaves the popup), and Discard goes to that page', async ({ browser }) => {
    const page = await start(browser);
    await openDirtyProviderForm(page);
    await body(page).getByRole('link', { name: 'Cancel' }).click();
    await discardQuestion(page);
    await confirmBox(page).locator('[data-confirm="no"]').click();
    await expect(popup(page)).toBeVisible();
    expect(await marker(page)).toBe('page-behind');
    await body(page).getByRole('link', { name: 'Cancel' }).click();
    await discardQuestion(page);
    await confirmBox(page).locator('[data-confirm="yes"]').click();
    await page.waitForFunction(() => (window as any).__marker === undefined);
    await ready(page);
    await expect(popup(page)).toBeHidden();
    expect(await path(page)).toBe('/providers');
  });

  test('C3 a Cancel link marked data-popup-close closes the popup, asking first when changed', async ({ browser }) => {
    const page = await start(browser);
    await stub(page, '/stub/form', { template: `<h1>Form</h1>${FORM()}`, title: 'Form' });
    await openVia(page, '/stub/form');
    await expect(body(page).locator('#f')).toBeVisible();
    await body(page).locator('#f-cancel').click(); // unchanged: no question
    await expectClosed(page);
    await openVia(page, '/stub/form');
    await body(page).locator('#f-in').fill('changed');
    await body(page).locator('#f-cancel').click();
    await discardQuestion(page);
    await confirmBox(page).locator('[data-confirm="yes"]').click();
    await expectClosed(page);
  });

  test('C3 the browser\'s Back asks when input changed (twice, if kept), and Discard closes the popup on the page behind', async ({ browser }) => {
    const page = await start(browser);
    await openDirtyProviderForm(page);
    await page.goBack();
    await discardQuestion(page);
    await confirmBox(page).locator('[data-confirm="no"]').click();
    await expect(popup(page)).toBeVisible();
    await expect(body(page).locator('#name')).toHaveValue('typed by hand');
    expect(await path(page)).toBe('/providers');
    await page.goBack();
    await discardQuestion(page);
    await confirmBox(page).locator('[data-confirm="yes"]').click();
    await expectClosed(page);
    expect(await path(page)).toBe('/providers');
    expect(await marker(page)).toBe('page-behind');
  });

  test('C3 opening something else inside the popup, and the Back arrow, ask when input changed', async ({ browser }) => {
    const page = await start(browser);
    await stub(page, '/stub/a', { template: `<h1>Alpha</h1>${FORM()}<a id="to-b" href="/stub/b" data-popup>to B</a>`, title: 'Alpha' });
    await stub(page, '/stub/b', { template: `<h1>Beta</h1>${FORM('/stub/save-b')}`, title: 'Beta' });
    await openVia(page, '/stub/a');
    await expect(body(page).locator('#f')).toBeVisible();

    // nested content with changed input in A: ask first
    await body(page).locator('#f-in').fill('edited in A');
    await body(page).locator('#to-b').click();
    await discardQuestion(page);
    await confirmBox(page).locator('[data-confirm="no"]').click();
    await expect(title(page)).toHaveText('Alpha');
    await expect(body(page).locator('#f-in')).toHaveValue('edited in A');
    await body(page).locator('#to-b').click();
    await discardQuestion(page);
    await confirmBox(page).locator('[data-confirm="yes"]').click();
    await expect(title(page)).toHaveText('Beta');
    await expect(page.locator('#popup-back')).toBeVisible();
    await settled(page);

    // the Back arrow with changed input in B
    await body(page).locator('#f-in').fill('edited in B');
    await page.locator('#popup-back').click();
    await discardQuestion(page);
    await confirmBox(page).locator('[data-confirm="no"]').click();
    await expect(title(page)).toHaveText('Beta');
    await page.locator('#popup-back').click();
    await discardQuestion(page);
    await confirmBox(page).locator('[data-confirm="yes"]').click();
    await expect(title(page)).toHaveText('Alpha');
    await expect(body(page).locator('#f-in')).toHaveValue('start'); // refreshed, nothing carried over
  });

  test('C3 a plain link out of the popup asks when changed, then goes to that page', async ({ browser }) => {
    const page = await start(browser);
    await stub(page, '/stub/out', { template: `<h1>Out</h1>${FORM()}<a id="away" href="/providers">Away</a>`, title: 'Out' });
    await openVia(page, '/stub/out');
    await body(page).locator('#f-in').fill('changed');
    await body(page).locator('#away').click();
    await discardQuestion(page);
    await confirmBox(page).locator('[data-confirm="no"]').click();
    await expect(popup(page)).toBeVisible();
    expect(await marker(page)).toBe('page-behind');
    await body(page).locator('#away').click();
    await discardQuestion(page);
    await confirmBox(page).locator('[data-confirm="yes"]').click();
    await page.waitForFunction(() => (window as any).__marker === undefined);
  });

  test('C3 no question for an unchanged form, a reverted edit, content with no form, or a data-autosave form', async ({ browser }) => {
    const page = await start(browser);

    await openVia(page, '/providers/new'); // unchanged
    await expect(body(page).locator('form')).toBeVisible();
    await page.locator('#popup-close').click();
    await expectClosed(page);

    await openVia(page, '/providers/new'); // edited, then put back
    await body(page).locator('#name').fill('abc');
    await body(page).locator('#name').fill('');
    await page.keyboard.press('Escape');
    await expectClosed(page);

    await stub(page, '/stub/plain', { template: '<h1>Plain</h1><p>read only</p>', title: 'Plain' });
    await openVia(page, '/stub/plain');
    await expect(title(page)).toHaveText('Plain');
    await page.mouse.click(4, 4);
    await expectClosed(page);

    await stub(page, '/stub/auto', {
      template: '<h1>Auto</h1><div data-autosave><form hx-post="/stub/autosave" hx-trigger="change"><input id="auto-in" name="x" value="1" /></form></div>',
      title: 'Auto',
    });
    await openVia(page, '/stub/auto');
    await body(page).locator('#auto-in').fill('2');
    await page.locator('#popup-close').click();
    await expectClosed(page);

    // a field outside any form is not checked
    await stub(page, '/stub/loose', { template: '<h1>Loose</h1><input id="loose" value="a" />', title: 'Loose' });
    await openVia(page, '/stub/loose');
    await body(page).locator('#loose').fill('b');
    await page.keyboard.press('Escape');
    await expectClosed(page);
  });

  test('C3 reloading with changed input does not ask', async ({ browser }) => {
    const page = await start(browser);
    await openDirtyProviderForm(page);
    await page.reload();
    await ready(page);
    await expect(popup(page)).toBeHidden();
    await expect(confirmBox(page)).toBeHidden();
    expect(await path(page)).toBe('/providers');
  });

  // ================================================================== C4 a successful save

  test('C4 a real save closes the popup, says "Saved." and leaves the page behind alone', async ({ browser }) => {
    const page = await start(browser);
    const name = unique('Popup provider');
    await openVia(page, '/providers/new');
    await body(page).locator('#name').fill(name);
    await body(page).locator('#secretKey').fill('sk_test_popup');
    await body(page).getByRole('button', { name: 'Create provider' }).click();
    await expectClosed(page);
    await expect(toastIn(page)).toHaveText(/Saved\./);
    await expect(toastIn(page)).toHaveClass(/toast--success/);
    await expect(toastIn(page)).toHaveAttribute('role', 'status');
    expect(await path(page)).toBe('/providers'); // htmx did not swap the page behind or push the new address
    expect(await marker(page)).toBe('page-behind');
    await expect(page.locator('#main h1')).toHaveText(/Providers/i);
    const list = JSON.stringify(await owner.get('/api/providers'));
    expect(list).toContain(name);
  });

  test('C4 a save shows the feature\'s own message, refreshes only the blocks listening for its event, and keeps the scroll position', async ({ browser }) => {
    const page = await start(browser);
    const block = await stub(page, '/stub/block', { template: 'refreshed', title: 'b' });
    const other = await stub(page, '/stub/other', { template: 'other refreshed', title: 'o' });
    await stub(page, '/stub/form', { template: `<h1>Form</h1>${FORM()}`, title: 'Form' });
    const save = await stub(page, '/stub/save', { method: 'POST', headers: SAVED('Item added', ['item-changed']) });
    await page.evaluate(() => {
      const main = document.getElementById('main')!;
      main.insertAdjacentHTML('beforeend',
        '<div id="blk" hx-get="/stub/block" hx-trigger="item-changed from:body" hx-swap="innerHTML">before</div>' +
        '<div id="oth" hx-get="/stub/other" hx-trigger="other-changed from:body" hx-swap="innerHTML">before</div>' +
        '<div style="height:3000px">tall</div>');
      (window as any).htmx.process(main);
      window.scrollTo(0, 700);
    });
    expect(await page.evaluate(() => window.scrollY)).toBe(700);
    await openVia(page, '/stub/form'); // the opener is fixed: scrolling stays at 700
    await expect(body(page).locator('#f')).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(700);
    await body(page).locator('#f-in').fill('new value');
    await body(page).locator('#f-save').click();
    await expectClosed(page);
    await expect(toastIn(page)).toHaveText(/Item added/);
    await expect(page.locator('#blk')).toHaveText('refreshed');
    await expect(page.locator('#oth')).toHaveText('before');
    expect(block.count).toBe(1);
    expect(other.count).toBe(0);
    expect(save.count).toBe(1);
    expect(await page.evaluate(() => window.scrollY)).toBe(700);
    expect(await path(page)).toBe('/providers');
    expect(await marker(page)).toBe('page-behind');
  });

  test('C4 without a message of its own a save says "Saved." and a delete says "Deleted."', async ({ browser }) => {
    const page = await start(browser);
    await stub(page, '/stub/form', {
      template: `<h1>Form</h1>${FORM()}<button type="button" id="rm" hx-delete="/stub/rm" hx-swap="none">Remove</button>`,
      title: 'Form',
    });
    await stub(page, '/stub/save', { method: 'POST', headers: SAVED() });
    await stub(page, '/stub/rm', { method: 'DELETE', headers: SAVED() });
    await openVia(page, '/stub/form');
    await body(page).locator('#f-save').click();
    await expectClosed(page);
    await expect(toastIn(page)).toHaveText(/^Saved\./);
    await openVia(page, '/stub/form');
    await body(page).locator('#rm').click();
    await expectClosed(page);
    await expect(toastIn(page)).toHaveText(/^Deleted\./);
  });

  test('C4 a non-ASCII message and an escaped header survive; messages are shown as text, not HTML', async ({ browser }) => {
    const page = await start(browser);
    await stub(page, '/stub/form', { template: `<h1>Form</h1>${FORM()}`, title: 'Form' });
    // as `sendSaved` writes them: non-ASCII as \uXXXX
    const message = 'Zapisano \u0142\u00f3d\u017a <img src=x onerror="window.__xss=1">';
    const header = JSON.stringify({ 'app:saved': { message } }).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
    await stub(page, '/stub/save', { method: 'POST', headers: { 'HX-Location': '/stub/done', 'HX-Trigger': header } });
    await openVia(page, '/stub/form');
    await body(page).locator('#f-save').click();
    await expectClosed(page);
    await expect(page.locator('.toast-region .toast__text')).toHaveText(message);
    expect(await page.evaluate(() => (window as any).__xss)).toBeUndefined();
  });

  test('C4 an in-place edit keeps the popup open, and its event still refreshes the page behind', async ({ browser }) => {
    const page = await start(browser);
    const block = await stub(page, '/stub/block', { template: 'refreshed', title: 'b' });
    await stub(page, '/stub/view', { template: `<h1>View</h1>${FORM('/stub/inline', 'put')}`, title: 'View' });
    await stub(page, '/stub/inline', { method: 'PUT', headers: { 'HX-Trigger': JSON.stringify({ 'item-changed': {} }) } });
    await page.evaluate(() => {
      const main = document.getElementById('main')!;
      main.insertAdjacentHTML('beforeend', '<div id="blk" hx-get="/stub/block" hx-trigger="item-changed from:body">before</div>');
      (window as any).htmx.process(main);
    });
    await openVia(page, '/stub/view');
    await body(page).locator('#f-in').fill('edited');
    await body(page).locator('#f-save').click();
    await expect(page.locator('#blk')).toHaveText('refreshed');
    expect(block.count).toBe(1);
    await expect(popup(page)).toBeVisible();
    await expect(title(page)).toHaveText('View');
    await expect(body(page).locator('#f-in')).toHaveValue('edited');
    // saved: closing now asks nothing
    await page.locator('#popup-close').click();
    await expectClosed(page);
  });

  test('C4 a save that finishes after the popup was closed still refreshes the page behind and says it saved', async ({ browser }) => {
    const page = await start(browser);
    const block = await stub(page, '/stub/block', { template: 'refreshed', title: 'b' });
    await stub(page, '/stub/form', { template: `<h1>Form</h1>${FORM()}`, title: 'Form' });
    await stub(page, '/stub/save', { method: 'POST', headers: SAVED('Late save', ['item-changed']), delayMs: 900 });
    await page.evaluate(() => {
      const main = document.getElementById('main')!;
      main.insertAdjacentHTML('beforeend', '<div id="blk" hx-get="/stub/block" hx-trigger="item-changed from:body">before</div>');
      (window as any).htmx.process(main);
    });
    await openVia(page, '/stub/form');
    await body(page).locator('#f-save').click(); // unchanged form, so closing asks nothing
    await page.locator('#popup-close').click();
    await expectClosed(page);
    await expect(page.locator('#blk')).toHaveText('refreshed', { timeout: 5000 });
    expect(block.count).toBe(1);
    await expect(toastIn(page)).toHaveText(/Late save/);
  });

  test('C4 htmx listeners of the popup content are gone after it closes', async ({ browser }) => {
    const page = await start(browser);
    const inner = await stub(page, '/stub/inner', { template: 'inner', title: 'i' });
    await stub(page, '/stub/live', {
      template: '<h1>Live</h1><div id="live" hx-get="/stub/inner" hx-trigger="x-changed from:body" hx-swap="innerHTML">waiting</div>',
      title: 'Live',
    });
    await openVia(page, '/stub/live');
    await expect(body(page).locator('#live')).toBeVisible();
    await page.evaluate(() => (window as any).htmx.trigger(document.body, 'x-changed'));
    await expect(body(page).locator('#live')).toHaveText('inner');
    expect(inner.count).toBe(1);
    await page.keyboard.press('Escape');
    await expectClosed(page);
    await page.evaluate(() => (window as any).htmx.trigger(document.body, 'x-changed'));
    await page.waitForTimeout(400);
    expect(inner.count).toBe(1);
  });

  // ================================================================== C5 errors

  test('C5 a 422 paints field errors next to their fields inside the popup, keeps everything typed and shows no toast', async ({ browser }) => {
    const page = await start(browser);
    await openVia(page, '/providers/new');
    await expect(body(page).locator('form')).toBeVisible();
    await body(page).locator('form [required]').evaluateAll((els) => els.forEach((e) => e.removeAttribute('required')));
    await body(page).locator('#webhookSecret').fill('whsec_typed');
    await body(page).getByRole('button', { name: 'Create provider' }).click();
    const nameError = body(page).locator('[data-error-for="name"]');
    await expect(nameError).not.toBeEmpty();
    await expect(popup(page)).toBeVisible();
    await expect(body(page).locator('#webhookSecret')).toHaveValue('whsec_typed');
    await expect(toastIn(page)).toHaveCount(0);
    // the error sits in the same group as its field
    await expect(body(page).locator('.form-group:has(#name) [data-error-for="name"]')).not.toBeEmpty();
  });

  test('C5 an error that belongs to no field shows at the top of the form, inside the popup', async ({ browser }) => {
    const page = await start(browser);
    await stub(page, '/stub/form', { template: `<h1>Form</h1>${FORM()}`, title: 'Form' });
    await stub(page, '/stub/save', { method: 'POST', status: 422, body: { errors: { unrelated: ['Something about the whole form'] } } });
    await openVia(page, '/stub/form');
    await body(page).locator('#f-in').fill('keep me');
    await body(page).locator('#f-save').click();
    const top = body(page).locator('form > [data-error-for="form"]');
    await expect(top).toHaveText('Something about the whole form');
    expect(await body(page).locator('form').evaluate((f) => f.firstElementChild === f.querySelector('[data-error-for="form"]'))).toBe(true);
    await expect(popup(page)).toBeVisible();
    await expect(body(page).locator('#f-in')).toHaveValue('keep me');
    await expect(toastIn(page)).toHaveCount(0);
  });

  test('C5 an error of another action shows as a message over the popup, which can be dismissed; the popup is untouched', async ({ browser }) => {
    const page = await start(browser);
    await stub(page, '/stub/form', {
      template: `<h1>Form</h1>${FORM()}<button type="button" id="rm" hx-delete="/stub/rm" hx-swap="none">Remove</button>`,
      title: 'Form',
    });
    await stub(page, '/stub/rm', { method: 'DELETE', status: 409, body: { message: 'It is in use' } });
    await openVia(page, '/stub/form');
    await body(page).locator('#f-in').fill('typed');
    await body(page).locator('#rm').click();
    await expect(toastIn(page)).toHaveText(/It is in use/);
    await expect(toastIn(page)).toHaveAttribute('role', 'alert');
    expect(await toastIn(page).evaluate((t) => !!t.closest('#popup'))).toBe(true); // over the popup, not under it
    await expect(popup(page)).toBeVisible();
    await expect(body(page).locator('#f-in')).toHaveValue('typed');
    await page.locator('.toast__close').click(); // clickable: the modal does not make it inert
    await expect(toastIn(page)).toHaveCount(0);
    await expect(popup(page)).toBeVisible();
  });

  test('C5 a field of the page behind with the same id does not capture the popup\'s label or errors', async ({ browser }) => {
    const page = await start(browser);
    await page.evaluate(() => {
      document.getElementById('main')!.insertAdjacentHTML('beforeend',
        '<form id="behind"><input id="name" value="page field" /><p data-error-for="name"></p></form>');
    });
    await openVia(page, '/providers/new');
    await expect(body(page).locator('#name')).toBeVisible();
    await body(page).getByText('Name (internal)').click(); // label[for=name]
    expect(await page.evaluate(() => document.activeElement?.id + ':' + !!document.activeElement?.closest('#popup'))).toBe('name:true');
    await page.keyboard.type('popup text');
    await expect(body(page).locator('#name')).toHaveValue('popup text');
    expect(await page.evaluate(() => (document.querySelector('#behind #name') as HTMLInputElement).value)).toBe('page field');
    // errors go to the popup's form
    await body(page).locator('form [required]').evaluateAll((els) => els.forEach((e) => e.removeAttribute('required')));
    await body(page).locator('#secretKey').fill('');
    await body(page).locator('#name').fill('');
    await body(page).getByRole('button', { name: 'Create provider' }).click();
    await expect(body(page).locator('[data-error-for="name"]')).not.toBeEmpty();
    await expect(page.locator('#behind [data-error-for="name"]')).toBeEmpty();
  });

  // ================================================================== C6 nested content

  test('C6 opening from inside replaces the content and shows a Back arrow; the arrow returns to the previous content, refreshed', async ({ browser }) => {
    const page = await start(browser);
    const a = await stub(page, '/stub/a', { template: '<h1>Alpha</h1><a id="to-b" href="/stub/b" data-popup>to B</a><a id="to-a" href="/stub/a" data-popup>self</a>', title: 'Alpha' });
    await stub(page, '/stub/b', { template: '<h1>Beta</h1><p id="in-b">beta content</p>', title: 'Beta' });
    await openVia(page, '/stub/a');
    await expect(title(page)).toHaveText('Alpha');
    await expect(page.locator('#popup-back')).toBeHidden();
    expect(a.count).toBe(1);

    await body(page).locator('#to-a').click(); // the current path again: no new level
    await expect(page.locator('#popup-back')).toBeHidden();

    await body(page).locator('#to-b').click();
    await expect(title(page)).toHaveText('Beta');
    await expect(body(page).locator('#in-b')).toBeVisible();
    await expect(body(page).locator('#to-b')).toHaveCount(0); // replaced, not stacked
    await expect(page.locator('#popup-back')).toBeVisible();
    await expect(page.locator('#popup-page')).toHaveAttribute('href', '/stub/b');

    const before = a.count;
    await page.locator('#popup-back').click();
    await expect(title(page)).toHaveText('Alpha');
    await expect(body(page).locator('#to-b')).toBeVisible();
    await expect(page.locator('#popup-back')).toBeHidden();
    expect(a.count).toBeGreaterThan(before); // refreshed
    expect(await path(page)).toBe('/providers');
  });

  test('C6 a successful save of the nested form returns to the previous content, refreshed, and keeps the popup open', async ({ browser }) => {
    const page = await start(browser);
    const a = await stub(page, '/stub/a', { template: '<h1>Alpha</h1><a id="to-b" href="/stub/b" data-popup>to B</a>', title: 'Alpha' });
    await stub(page, '/stub/b', { template: `<h1>Beta</h1>${FORM('/stub/save-b')}`, title: 'Beta' });
    await stub(page, '/stub/save-b', { method: 'POST', headers: SAVED('Nested saved') });
    await openVia(page, '/stub/a');
    await body(page).locator('#to-b').click();
    await expect(title(page)).toHaveText('Beta');
    const before = a.count;
    await body(page).locator('#f-in').fill('x');
    await body(page).locator('#f-save').click();
    await expect(title(page)).toHaveText('Alpha');
    await expect(popup(page)).toBeVisible();
    await expect(page.locator('#popup-back')).toBeHidden();
    await expect(toastIn(page)).toHaveText(/Nested saved/);
    expect(a.count).toBeGreaterThan(before);
  });

  test('C6 a GET that answers HX-Location loads that path in the popup at the same level', async ({ browser }) => {
    const page = await start(browser);
    await stub(page, '/stub/redir', { template: '', headers: { 'HX-Location': JSON.stringify({ path: '/stub/b', target: '#main', swap: 'innerHTML' }) } });
    await stub(page, '/stub/b', { template: '<h1>Beta</h1><p id="in-b">landed</p>', title: 'Beta' });
    await openVia(page, '/stub/redir');
    await expect(title(page)).toHaveText('Beta');
    await expect(body(page).locator('#in-b')).toBeVisible();
    await expect(page.locator('#popup-back')).toBeHidden(); // same level
    await expect(page.locator('#popup-page')).toHaveAttribute('href', '/stub/b');
    expect(await path(page)).toBe('/providers');
  });

  // ================================================================== C7 address bar, history, session

  test('C7 the address and the tab title describe the page behind while a popup is open', async ({ browser }) => {
    const page = await start(browser);
    await stub(page, '/stub/a', { template: '<h1>Popup heading</h1><a id="to-b" href="/stub/b" data-popup>to B</a>', title: 'Popup page title' });
    await stub(page, '/stub/b', { template: '<h1>Nested heading</h1>', title: 'Nested page title' });
    const before = await page.evaluate(() => ({ title: document.title, url: location.href }));
    await openVia(page, '/stub/a');
    await expect(title(page)).toHaveText('Popup page title');
    await body(page).locator('#to-b').click();
    await expect(title(page)).toHaveText('Nested page title');
    const during = await page.evaluate(() => ({ title: document.title, url: location.href }));
    expect(during).toEqual(before);
    await page.keyboard.press('Escape');
    await expectClosed(page);
    const after = await page.evaluate(() => ({ title: document.title, url: location.href }));
    expect(after).toEqual(before);
  });

  test('C7 the browser\'s Back closes the whole popup, nested content included, and stays on the page; Forward does not reopen it', async ({ browser }) => {
    const page = await start(browser);
    await stub(page, '/stub/a', { template: '<h1>Alpha</h1><a id="to-b" href="/stub/b" data-popup>to B</a>', title: 'Alpha' });
    await stub(page, '/stub/b', { template: '<h1>Beta</h1>', title: 'Beta' });
    await openVia(page, '/stub/a');
    await body(page).locator('#to-b').click();
    await expect(title(page)).toHaveText('Beta');
    await page.goBack();
    await expectClosed(page);
    expect(await path(page)).toBe('/providers');
    expect(await marker(page)).toBe('page-behind');
    await expect(page.locator('#main h1')).toBeVisible();

    await page.goForward(); // onto the popup entry: goes straight back
    await page.waitForTimeout(300);
    await expect(popup(page)).toBeHidden();
    expect(await path(page)).toBe('/providers');
    expect(await page.evaluate(() => history.state?.popup ?? null)).toBeNull();
    expect(await marker(page)).toBe('page-behind');
  });

  test('C7 reloading while a popup is open shows the page without the popup', async ({ browser }) => {
    const page = await start(browser);
    await stub(page, '/stub/a', { template: '<h1>Alpha</h1>', title: 'Alpha' });
    await openVia(page, '/stub/a');
    await expect(title(page)).toHaveText('Alpha');
    await page.reload();
    await ready(page);
    await expect(popup(page)).toBeHidden();
    await expect(page.locator('#popup-body')).toBeEmpty();
    expect(await path(page)).toBe('/providers');
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => history.state?.popup ?? null)).toBeNull(); // the popup entry was stepped back over
  });

  test('C7 an expired session during a save goes to login, then back to the page behind, without the popup', async ({ browser }) => {
    const user = await userApi();
    try {
      const page = await start(browser, '/providers', user.token!);
      await openVia(page, '/providers/new');
      await expect(body(page).locator('form')).toBeVisible();
      await body(page).locator('#name').fill('whatever');
      await body(page).locator('#secretKey').fill('sk_test_expired');
      await page.context().clearCookies();
      await body(page).getByRole('button', { name: 'Create provider' }).click();
      await page.waitForURL(/\/login/);
      const url = new URL(page.url());
      expect(url.searchParams.get('returnTo')).toBe('/providers'); // the page behind, not /providers/new
      await page.locator('input[name="email"]').fill(user.email);
      await page.locator('input[name="password"]').fill('password-123');
      await page.getByRole('button', { name: /log ?in|sign ?in/i }).click();
      await page.waitForURL((u) => u.pathname === '/providers');
      await ready(page);
      await expect(popup(page)).toBeHidden();
      await expect(page.locator('#popup-body')).toBeEmpty();
    } finally {
      await user.dispose();
    }
  });

  test('C7 an expired session when the popup loads goes to login with the page behind as returnTo; no error shown in the popup', async ({ browser }) => {
    const user = await userApi();
    try {
      const page = await start(browser, '/providers', user.token!);
      await page.context().clearCookies();
      await openVia(page, '/providers/new', 'a', false);
      await page.waitForURL(/\/login/);
      expect(new URL(page.url()).searchParams.get('returnTo')).toBe('/providers');
    } finally {
      await user.dispose();
    }
  });

  // ================================================================== C8 keyboard, focus, small screens

  test('C8 focus moves into the popup, stays inside, and returns to the opener; the page behind is inert', async ({ browser }) => {
    const page = await start(browser);
    await stub(page, '/stub/a', { template: '<h1>Alpha</h1><a href="/stub/b" data-popup>one</a><button type="button">two</button>', title: 'Alpha' });
    await openVia(page, '/stub/a');
    await expect(title(page)).toHaveText('Alpha');
    expect(await focusInside(page, '#popup')).toBe(true);
    // A native modal dialog may hand focus to the browser's own UI after its last control (activeElement is then
    // <body>); what must never happen is focus landing on the page behind.
    const where = () => page.evaluate(() => {
      const a = document.activeElement;
      return a === document.body || !a ? 'browser' : a.closest('#popup') ? 'popup' : `page:${a.tagName}#${a.id}`;
    });
    const seen = new Set<string>();
    for (let i = 0; i < 14; i++) { await page.keyboard.press('Tab'); seen.add(await where()); }
    for (let i = 0; i < 14; i++) { await page.keyboard.press('Shift+Tab'); seen.add(await where()); }
    expect([...seen].filter((w) => w.startsWith('page:')), 'focus reached the page behind').toEqual([]);
    expect(seen.has('popup')).toBe(true);
    expect(await page.evaluate(() => document.querySelector(':modal')?.id)).toBe('popup');
    await expect(popup(page)).toHaveAttribute('aria-labelledby', 'popup-title');
    await expect(page.locator('#popup-close')).toHaveAttribute('aria-label', 'Close');
    await expect(page.locator('#popup-back')).toHaveAttribute('aria-label', 'Back');
    await page.keyboard.press('Escape');
    await expectClosed(page);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('op');
  });

  test('C8 when a refresh replaced the opener, focus goes to the opener with the same path, else to the page', async ({ browser }) => {
    const page = await start(browser);
    await stub(page, '/stub/a', { template: '<h1>Alpha</h1>', title: 'Alpha' });
    await openVia(page, '/stub/a');
    await expect(title(page)).toHaveText('Alpha');
    await page.evaluate(() => { // a refresh of the block: the opener is replaced by a new element
      const old = document.getElementById('op')!;
      const fresh = old.cloneNode(true) as HTMLElement;
      fresh.id = 'op2';
      old.replaceWith(fresh);
    });
    await page.keyboard.press('Escape');
    await expectClosed(page);
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('op2');

    await openVia(page, '/stub/a');
    await expect(title(page)).toHaveText('Alpha');
    await page.evaluate(() => { document.getElementById('op')?.remove(); document.getElementById('op2')?.remove(); });
    await page.keyboard.press('Escape');
    await expectClosed(page);
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('main');
  });

  test('C8 at 640px or less the popup fills the screen; wider it is a window', async ({ browser }) => {
    const page = await start(browser);
    await stub(page, '/stub/a', { template: '<h1>Alpha</h1><p>x</p>', title: 'Alpha' });
    await openVia(page, '/stub/a');
    await expect(title(page)).toHaveText('Alpha');
    const dims = () => page.locator('#popup').evaluate((d) => {
      const r = d.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y), radius: getComputedStyle(d).borderTopLeftRadius, vw: innerWidth, vh: innerHeight };
    });
    const rootPx = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
    const desktop = await dims();
    expect(desktop.w).toBeLessThan(desktop.vw);
    expect(desktop.w).toBeLessThanOrEqual(44 * rootPx); // min(44rem, 100% - 2rem)

    await page.setViewportSize({ width: 390, height: 780 });
    await expect.poll(async () => { const d = await dims(); return [d.w, d.h, d.x, d.y]; }).toEqual([390, 780, 0, 0]);
    expect((await dims()).radius).toBe('0px');

    await page.setViewportSize({ width: 640, height: 780 });
    await expect.poll(async () => (await dims()).w).toBe(640);

    await page.setViewportSize({ width: 700, height: 780 });
    await expect.poll(async () => (await dims()).w).toBeLessThan(700);
    await expect(popup(page)).toBeVisible();
  });

  test('C8 the whole flow works with the keyboard alone', async ({ browser }) => {
    const page = await start(browser);
    await stub(page, '/stub/a', { template: `<h1>Alpha</h1>${FORM()}`, title: 'Alpha' });
    await stub(page, '/stub/save', { method: 'POST', headers: SAVED('Done by keyboard') });
    await page.evaluate(() => {
      document.getElementById('main')!.insertAdjacentHTML('beforeend', '<a id="kb" href="/stub/a" data-popup style="position:relative;z-index:1">Keyboard opener</a>');
    });
    await page.locator('#kb').focus();
    await page.keyboard.press('Enter');
    await expect(body(page).locator('#f')).toBeVisible();
    await settled(page); // the popup moves focus to its title on settle; a key press before that races it
    await body(page).locator('#f-in').focus();
    await page.keyboard.type(' more');
    await page.locator('#f-save').focus();
    await page.keyboard.press('Enter');
    await expectClosed(page);
    await expect(toastIn(page)).toHaveText(/Done by keyboard/);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('kb');
  });

  // ================================================================== C9 confirmations

  async function newProvider() {
    return owner.post<{ id: number; name: string }>('/api/providers', {
      name: unique('Confirm provider'), type: 'Stripe', config: '{}', secretKey: 'sk_test_confirm',
    });
  }
  const providerExists = async (id: number) => (await owner.raw.get(`/api/providers/${id}`)).status() === 200;

  test('C9 an existing hx-confirm uses the app\'s dialog: the button\'s text, Cancel focused, Cancel and Escape and Enter do nothing', async ({ browser }) => {
    const target = await newProvider();
    const page = await start(browser, `/providers/${target.id}`);
    const del = page.getByRole('button', { name: 'Delete' });

    await del.click();
    await expect(confirmBox(page)).toBeVisible();
    await expect(page.locator('#confirm-question')).toHaveText('Delete this provider?');
    await expect(confirmBox(page).locator('[data-confirm="yes"]')).toHaveText('Delete');
    await expect(confirmBox(page).locator('[data-confirm="yes"]')).toHaveClass(/btn--danger/);
    await expect(confirmBox(page).locator('[data-confirm="no"]')).toBeFocused();
    await confirmBox(page).locator('[data-confirm="no"]').click();
    await expect(confirmBox(page)).toBeHidden();

    await del.click();
    await page.keyboard.press('Escape');
    await expect(confirmBox(page)).toBeHidden();

    await del.click();
    await expect(confirmBox(page).locator('[data-confirm="no"]')).toBeFocused();
    await page.keyboard.press('Enter'); // Enter cancels
    await expect(confirmBox(page)).toBeHidden();

    await del.click();
    await page.mouse.click(4, 4); // a click outside does nothing
    await expect(confirmBox(page)).toBeVisible();
    await page.keyboard.press('Escape');

    await page.waitForTimeout(300);
    expect(await providerExists(target.id)).toBe(true);
    expect(await path(page)).toBe(`/providers/${target.id}`);

    await del.click();
    await confirmBox(page).locator('[data-confirm="yes"]').click();
    await page.waitForURL((u) => u.pathname === '/providers');
    expect(await providerExists(target.id)).toBe(false);
  });

  test('C9 a confirmation over a popup with changed input: Cancel and Escape leave the popup as it was; the question is text, not HTML', async ({ browser }) => {
    const page = await start(browser);
    await stub(page, '/stub/form', {
      template: `<h1>Form</h1>${FORM()}<button type="button" id="rm" class="btn btn--danger" hx-delete="/stub/rm" hx-swap="none" hx-confirm="Remove &lt;img src=x onerror=&quot;window.__xss=1&quot;&gt; for good?">Remove it</button>`,
      title: 'Form',
    });
    const rm = await stub(page, '/stub/rm', { method: 'DELETE' });
    await openVia(page, '/stub/form');
    await body(page).locator('#f-in').fill('typed and kept');
    await body(page).locator('#rm').click();
    await expect(confirmBox(page)).toBeVisible();
    await expect(page.locator('#confirm-question')).toHaveText('Remove <img src=x onerror="window.__xss=1"> for good?');
    expect(await page.evaluate(() => (window as any).__xss)).toBeUndefined();
    await expect(confirmBox(page).locator('[data-confirm="yes"]')).toHaveText('Remove it');
    await expect(confirmBox(page).locator('[data-confirm="no"]')).toBeFocused();
    await page.keyboard.press('Escape'); // closes only the confirmation
    await expect(confirmBox(page)).toBeHidden();
    await expect(popup(page)).toBeVisible();
    await expect(body(page).locator('#f-in')).toHaveValue('typed and kept');

    await body(page).locator('#rm').click();
    await confirmBox(page).locator('[data-confirm="no"]').click();
    await expect(popup(page)).toBeVisible();
    await expect(body(page).locator('#f-in')).toHaveValue('typed and kept');
    expect(rm.count).toBe(0);
    expect(await focusInside(page, '#popup')).toBe(true);

    await body(page).locator('#rm').click();
    await confirmBox(page).locator('[data-confirm="yes"]').click();
    await expect.poll(() => rm.count).toBe(1);
    await expect(popup(page)).toBeVisible(); // an in-place action: the popup stays
  });

  test('C9 the pressed submit button\'s name and value still reach the server after the confirmation', async ({ browser }) => {
    const page = await start(browser);
    await stub(page, '/stub/multi', {
      template: '<h1>Multi</h1><form id="m" hx-post="/stub/act" hx-swap="none" hx-confirm="Are you sure?"><input name="k" value="v" />' +
        '<button type="submit" name="act" value="archive">Archive</button><button type="submit" name="act" value="purge" class="btn btn--danger">Purge</button></form>',
      title: 'Multi',
    });
    const act = await stub(page, '/stub/act', { method: 'POST' });
    await openVia(page, '/stub/multi');
    await body(page).getByRole('button', { name: 'Purge' }).click();
    await expect(confirmBox(page).locator('[data-confirm="yes"]')).toHaveText('Purge');
    await expect(confirmBox(page).locator('[data-confirm="yes"]')).toHaveClass(/btn--danger/);
    await confirmBox(page).locator('[data-confirm="yes"]').click();
    await expect.poll(() => act.count).toBe(1);
    expect(act.bodies[0]).toContain('act=purge');
    expect(act.bodies[0]).toContain('k=v');
  });

  test('C9 a confirmation with a button without text says "OK"', async ({ browser }) => {
    const page = await start(browser);
    await page.evaluate(() => {
      document.getElementById('main')!.insertAdjacentHTML('beforeend',
        '<button type="button" id="icon" aria-label="Remove" hx-get="/stub/never" hx-swap="none" hx-confirm="Really?"><i></i></button>');
      (window as any).htmx.process(document.getElementById('main'));
    });
    await page.locator('#icon').click();
    await expect(confirmBox(page).locator('[data-confirm="yes"]')).toHaveText('OK');
    await expect(confirmBox(page).locator('[data-confirm="no"]')).toHaveText('Cancel');
    await confirmBox(page).locator('[data-confirm="no"]').click();
  });

  test('C9 the browser\'s Back answers a confirmation "no" first, then closes the popup', async ({ browser }) => {
    const page = await start(browser);
    await stub(page, '/stub/form', {
      template: '<h1>Form</h1><button type="button" id="rm" hx-delete="/stub/rm" hx-swap="none" hx-confirm="Sure?">Remove</button>',
      title: 'Form',
    });
    const rm = await stub(page, '/stub/rm', { method: 'DELETE' });
    await openVia(page, '/stub/form');
    await body(page).locator('#rm').click();
    await expect(confirmBox(page)).toBeVisible();
    await page.goBack();
    await expect(confirmBox(page)).toBeHidden();
    await expectClosed(page);
    expect(await path(page)).toBe('/providers');
    await page.waitForTimeout(200);
    expect(rm.count).toBe(0);
  });

  test('C9 a confirmation on a page with no popup open works the same and leaves no popup behind', async ({ browser }) => {
    const target = await newProvider();
    const page = await start(browser, `/providers/${target.id}`);
    await page.getByRole('button', { name: 'Delete' }).click();
    await expect(confirmBox(page)).toBeVisible();
    await expect(popup(page)).toBeHidden();
    await page.locator('#confirm-dialog [data-confirm="no"]').click();
    expect(await providerExists(target.id)).toBe(true);
  });

  test('after Back restored a page from the history cache, a confirmation still asks once and the popup still opens and closes', async ({ browser }) => {
    const page = await start(browser);
    await page.getByRole('link', { name: 'New Provider' }).first().click();
    await expect(page).toHaveURL(/\/providers\/new$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/providers$/);
    await expect(page.locator('#main h1')).toHaveText('Providers');
    await stub(page, '/stub/a', { template: '<h1>A</h1><button type="button" id="del" hx-delete="/stub/del" hx-confirm="Sure?" hx-swap="none">Delete</button>', title: 'A' });
    const del = await stub(page, '/stub/del', { method: 'DELETE', body: '' });
    await openVia(page, '/stub/a');
    await body(page).locator('#del').click();
    await confirmBox(page).locator('[data-confirm="yes"]').click();
    await expect.poll(() => del.count).toBe(1);
    await expect(confirmBox(page)).toBeHidden();
    await page.locator('#popup-close').click();
    await expectClosed(page);
    await expect(page).toHaveURL(/\/providers$/);
    expect(del.count).toBe(1);
  });
});
