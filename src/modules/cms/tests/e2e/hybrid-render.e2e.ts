import { test, expect, type Browser, type Page } from '@playwright/test';
import { BASE_URL, unique, userApi, type JsonClient } from '../../../../shared/tests/support/e2e';

/**
 * The client half of `@RenderX` (web/js/app.js): swaps that arrive before the shared partials are
 * loaded, and the browser's Back button. Needs a real browser and internet (htmx comes from a CDN).
 */
test.describe('hybrid render', { tag: '@hybrid-render' }, () => {
  let owner: JsonClient;
  let target: { id: number; slug: string; title: string };

  test.beforeAll(async () => {
    owner = await userApi();
    target = await owner.post('/api/pages', { title: unique('Hybrid page'), content: '<p>x</p>' });
  });
  test.afterAll(async () => {
    await owner?.dispose();
  });

  async function signedIn(browser: Browser) {
    const context = await browser.newContext({ baseURL: BASE_URL });
    await context.addCookies([{ name: 'access_token', value: owner.token!, url: BASE_URL }]);
    return { context, page: await context.newPage() };
  }
  const htmxReady = (page: Page) => page.waitForFunction(() => typeof (window as any).htmx !== 'undefined' && !!document.querySelector('#main h1'));
  const heading = (page: Page) => page.locator('#main h1');

  test('a link clicked before the partials are loaded still swaps, once they are', async ({ browser }) => {
    const { context, page } = await signedIn(browser);
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/_partials', async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(`/pages/${target.slug}`);
    await htmxReady(page);
    const answered = page.waitForResponse((r) => r.url().endsWith(`/pages/${target.id}/edit`));
    await page.getByRole('link', { name: 'Edit' }).click();
    await answered;
    release();
    await expect(page.locator('#main form')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/pages/${target.id}/edit$`));
    await context.close();
  });

  test('links keep working after Back', async ({ browser }) => {
    const { context, page } = await signedIn(browser);
    await page.goto(`/pages/${target.slug}`);
    await htmxReady(page);
    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(page.locator('#main form')).toBeVisible();
    await page.goBack();
    await expect(heading(page)).toHaveText(target.title);
    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(page.locator('#main form')).toBeVisible();
    await context.close();
  });

  test('Back to a page missing from the history cache shows the page, not its JSON', async ({ browser }) => {
    const { context, page } = await signedIn(browser);
    await page.goto(`/pages/${target.slug}`);
    await htmxReady(page);
    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(page.locator('#main form')).toBeVisible();
    await page.evaluate(() => {
      localStorage.removeItem('htmx-history-cache');
      sessionStorage.removeItem('htmx-history-cache');
    });
    await page.goBack();
    await expect(heading(page)).toHaveText(target.title);
    await expect(page.locator('body')).not.toContainText('"template"');
    await context.close();
  });

  test('a dropdown menu opens, and closes on Escape, a click outside and a choice', async ({ browser }) => {
    const { context, page } = await signedIn(browser);
    await page.goto('/pages');
    await page.waitForFunction(() => typeof (window as any).Alpine !== 'undefined');
    // No page of the kit has a menu yet: the markup is the one in docs/system/WEB.md.
    await page.evaluate(() => {
      document.querySelector('#main .page-header')!.insertAdjacentHTML('beforeend', `
        <div class="menu" x-data="menu" @keydown.escape="onEscape($event)" @click.outside="close()">
          <button type="button" class="menu__button" :aria-expanded="open" @click="toggle()" aria-haspopup="true">More</button>
          <div class="menu__items" x-show="open" x-cloak @click="onItem()"><button type="button" class="menu__item">Pick me</button></div>
        </div>`);
    });
    const button = page.getByRole('button', { name: 'More', exact: true });
    const item = page.getByRole('button', { name: 'Pick me' });
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(item).toBeHidden();
    const closers = [() => page.keyboard.press('Escape'), () => page.locator('#main h1').click(), () => item.click()];
    for (const close of closers) {
      await button.click();
      await expect(item).toBeVisible();
      await close();
      await expect(item).toBeHidden();
    }
    await expect(button).toBeFocused();
    await context.close();
  });
});
