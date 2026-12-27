import { test, expect, type Browser } from '@playwright/test';
import { BASE_URL, HX, USER_PASSWORD, confirmIn, mainOf, unique, userApi, type JsonClient } from '../../../../shared/tests/support/e2e';

test.describe('settings and account', { tag: '@settings' }, () => {
  type User = JsonClient & { email: string };
  const users: User[] = [];
  async function newUser(): Promise<User> {
    const user = await userApi();
    users.push(user);
    return user;
  }
  test.afterAll(async () => { await Promise.all(users.map((u) => u.dispose())); });

  async function signedIn(browser: Browser, user: User) {
    const context = await browser.newContext({ baseURL: BASE_URL });
    await context.addCookies([{ name: 'access_token', value: user.token!, url: BASE_URL }]);
    const page = await context.newPage();
    return { context, page };
  }

  test('both render paths show the account group; a visitor is sent to log in', async ({ request }) => {
    const user = await newUser();
    const full = mainOf(await (await user.raw.get('/settings', { headers: { accept: 'text/html' } })).text());
    expect(full).toContain('id="account-profile"');
    expect(full).toContain(user.email);
    const hx = await (await user.raw.get('/settings', { headers: HX })).json();
    expect(hx.data.groups.map((g: { key: string }) => g.key)).toContain('account');
    expect((await request.get(`${BASE_URL}/settings`, { headers: HX })).status()).toBe(401);
  });

  test('saving the profile updates the page and the navigation without a reload', async ({ browser }) => {
    const { context, page } = await signedIn(browser, await newUser());
    await page.goto('/pages');
    await page.locator('#sidebar summary', { hasText: 'Settings' }).click();
    await page.locator('#sidebar').getByRole('link', { name: 'Account' }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await page.evaluate(() => { (window as any).__same = true; });
    const name = unique('<b>Ann</b>');
    await page.getByLabel('Name', { exact: true }).fill(name);
    await page.getByLabel('Timezone').selectOption('Asia/Tokyo');
    await page.getByRole('button', { name: 'Save profile' }).click();
    await expect(page.locator('.toast--success')).toContainText('Profile saved.');
    await expect(page.locator('.sidebar__user')).toHaveText(name);
    await expect(page.locator('.sidebar__user b')).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__same)).toBe(true);
    await page.reload();
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue(name);
    await expect(page.getByLabel('Timezone')).toHaveValue('Asia/Tokyo');
    await context.close();
  });

  test('a new email needs the current password, and a taken one is refused; then it logs in', async ({ browser }) => {
    const user = await newUser();
    const other = await newUser();
    const { context, page } = await signedIn(browser, user);
    await page.goto('/settings');
    const form = page.locator('#account-email-block');
    const next = `${unique('new')}@example.com`.toLowerCase().replace(/\s/g, '');
    const save = async (email: string, password: string) => {
      await form.getByLabel('Email').fill(email);
      await form.getByLabel('Current password').fill(password);
      await form.getByRole('button', { name: 'Save email' }).click();
    };
    await save(next, 'wrong');
    await expect(form.locator('[data-error-for="form"]')).toHaveText('Current password is incorrect');
    await save(other.email, USER_PASSWORD);
    await expect(form.locator('[data-error-for="form"]')).toHaveText('Email already registered');
    await save(next, USER_PASSWORD);
    await expect(page.locator('.sidebar__user')).toHaveText(next);
    await expect(form.getByLabel('Current password')).toHaveValue('');
    expect((await user.raw.post('/api/auth/login', { data: { email: next, password: USER_PASSWORD } })).status()).toBe(200);
    await context.close();
  });

  test('a changed password signs other devices out and keeps this browser in', async ({ browser }) => {
    const user = await newUser(); // the API client is the other device
    const { context, page } = await signedIn(browser, user);
    await page.goto('/settings');
    const form = page.locator('#account-password');
    const fill = async (current: string, next: string, again: string) => {
      await form.getByLabel('Current password').fill(current);
      await form.getByLabel('New password (min').fill(next);
      await form.getByLabel('New password again').fill(again);
      await form.getByRole('button', { name: 'Change password' }).click();
    };
    await fill(USER_PASSWORD, 'brand-new-pass', 'something else');
    await expect(form.locator('[data-error-for="repeatPassword"]')).toHaveText("The passwords don't match.");
    await fill(USER_PASSWORD, 'brand-new-pass', 'brand-new-pass');
    await expect(page.locator('.toast--success')).toContainText('Password changed');
    expect((await user.raw.get('/api/account')).status()).toBe(401);
    await page.reload();
    await expect(page.locator('#account-password')).toBeVisible();
    const login = (password: string) => user.raw.post('/api/auth/login', { data: { email: user.email, password } });
    expect((await login(USER_PASSWORD)).status()).toBe(401);
    expect((await login('brand-new-pass')).status()).toBe(200);
    await context.close();
  });

  test('"Sign out other devices" ends every session but this one', async ({ browser }) => {
    const user = await newUser();
    const { context, page } = await signedIn(browser, user);
    await page.goto('/settings');
    await confirmIn(page, 'Sign out other devices');
    await expect(page.locator('.toast--success')).toContainText('Other devices were signed out.');
    expect((await user.raw.get('/api/account')).status()).toBe(401);
    await page.reload();
    await expect(page.locator('#account-profile')).toBeVisible();
    await context.close();
  });

  test('with a second group there are tabs: a click switches and names the tab in the address, without a history step', async ({ browser }) => {
    const { context, page } = await signedIn(browser, await newUser());
    // The kit registers one group, so a second one is added to the response.
    await page.route((u) => u.pathname === '/settings', async (route) => {
      if (route.request().headers()['hx-request'] !== 'true') return route.continue();
      const response = await route.fetch();
      const json = await response.json();
      json.data.groups = [json.data.groups.find((g: { key: string }) => g.key === 'account'), { key: 'tags', title: 'Tags', html: '<p>Tag settings</p>' }];
      json.data.showTabs = true;
      return route.fulfill({ response, json });
    });
    await page.goto('/pages');
    await page.locator('#sidebar summary', { hasText: 'Settings' }).click();
    await page.locator('#sidebar').getByRole('link', { name: 'Account' }).click();
    const tabs = page.locator('.settings-tabs');
    await expect(tabs.getByRole('link', { name: 'Account' })).toHaveAttribute('aria-current', 'true');
    await expect(page.getByText('Tag settings')).toBeHidden();
    await tabs.getByRole('link', { name: 'Tags' }).click();
    await expect(page.getByText('Tag settings')).toBeVisible();
    await expect(page.locator('#account-profile')).toBeHidden();
    await expect(page).toHaveURL(/\/settings#tags$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/pages$/);
    await context.close();
  });
});
