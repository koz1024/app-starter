import { test, expect } from '@playwright/test';
import { BASE_URL, HX, userApi, type JsonClient } from '../../../../shared/tests/support/e2e';

/** `GET /`: the landing page for visitors, the home page for members. No module of the kit registers one. */
test.describe('landing and home', { tag: '@landing' }, () => {
  let member: JsonClient;
  test.beforeAll(async () => { member = await userApi(); });
  test.afterAll(async () => { await member?.dispose(); });

  test('a visitor sees the app name with links to log in and register, and every page is titled', async ({ page }) => {
    await page.goto('/');
    const name = (await page.locator('.landing h1').textContent())!.trim();
    expect(name).not.toBe('');
    await expect(page).toHaveTitle(name);
    await expect(page.locator('.public-header .sidebar__brand')).toContainText(name);
    await page.locator('.landing').getByRole('link', { name: 'Login' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goBack();
    await page.locator('.landing').getByRole('link', { name: 'Register' }).click();
    await expect(page).toHaveURL(/\/register$/);
  });

  test('a visitor whose session ended is sent to log in by an HTMX click, not shown the landing page inside the shell', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/`, { headers: HX });
    expect(res.headers()['hx-redirect']).toContain('/login');
  });

  test('a member goes to the member home, by address and by the logo', async ({ browser }) => {
    const context = await browser.newContext({ baseURL: BASE_URL });
    await context.addCookies([{ name: 'access_token', value: member.token!, url: BASE_URL }]);
    const page = await context.newPage();
    await page.goto('/');
    const home = page.url();
    expect(new URL(home).pathname).not.toBe('/');
    await page.goto('/integrations/llm');
    await page.waitForFunction(() => typeof (window as any).htmx !== 'undefined');
    await page.locator('#sidebar .sidebar__brand').click();
    await expect(page).toHaveURL(home);
    await expect(page.locator('#main h1')).toBeVisible();
    await context.close();
  });
});
