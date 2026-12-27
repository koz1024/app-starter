import { test, expect } from '@playwright/test';
import mysql from 'mysql2/promise';
import { BASE_URL, unique, userApi } from '../../../../shared/tests/support/e2e';

test.describe('timezone', { tag: '@timezone' }, () => {
  test('a date reads the same on a full load and after a swap: in the account\'s zone, not the browser\'s', async ({ browser }) => {
    const user = await userApi('Asia/Tokyo');
    const { id } = await user.post<{ id: number }>('/api/integrations', { name: 'Mine', type: 'OpenRouter', settings: '{"model":"x/y"}', apiKey: 'sk-secret-1234' });
    const db = await mysql.createConnection({ uri: process.env.DATABASE_URL!, timezone: 'Z' });
    await db.execute("SET time_zone = '+00:00'");
    await db.execute("UPDATE integrations SET updated_at = '2026-01-01 20:00:00' WHERE id = ?", [id]);
    await db.end();

    const context = await browser.newContext({ baseURL: BASE_URL, timezoneId: 'America/New_York' });
    await context.addCookies([{ name: 'access_token', value: user.token!, url: BASE_URL }]);
    const page = await context.newPage();
    const main = page.locator('#main');
    await page.goto('/integrations/llm');
    await expect(main).toContainText(/Updated Jan 2, 2026, 5:00\sAM/);
    await page.goto('/pages');
    await page.waitForFunction(() => typeof (window as any).htmx !== 'undefined');
    await page.evaluate(() => (window as any).htmx.ajax('get', '/integrations/llm', { target: '#main' }));
    await expect(main).toContainText(/Updated Jan 2, 2026, 5:00\sAM/);
    await context.close();
    await user.dispose();
  });

  test('the register form sends the browser\'s zone', async ({ browser }) => {
    const context = await browser.newContext({ baseURL: BASE_URL, timezoneId: 'Europe/Berlin' });
    const page = await context.newPage();
    await page.goto('/register');
    await expect(page.locator('input[name="timezone"]')).toHaveValue('Europe/Berlin');
    const email = `${unique('zone')}@example.com`;
    await page.locator('#email').fill(email);
    await page.locator('#password').fill('password-123');
    await page.getByRole('button', { name: 'Register' }).click();
    await page.waitForURL('**/pages');
    const db = await mysql.createConnection(process.env.DATABASE_URL!);
    const [rows] = await db.execute<mysql.RowDataPacket[]>('SELECT timezone FROM users WHERE email = ?', [email]);
    await db.end();
    expect(rows[0].timezone).toBe('Europe/Berlin');
    await context.close();
  });
});
