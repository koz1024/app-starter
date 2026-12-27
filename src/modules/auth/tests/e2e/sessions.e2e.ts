import { test, expect } from '@playwright/test';
import mysql from 'mysql2/promise';
import { unique, userApi } from '../../../../shared/tests/support/e2e';

/** A session is checked against the user's row on every request: no API changes these columns, so the test does. */
test.describe('sessions', { tag: '@sessions' }, () => {
  let db: mysql.Connection;
  test.beforeAll(async () => {
    db = await mysql.createConnection(process.env.DATABASE_URL!);
  });
  test.afterAll(async () => {
    await db?.end();
  });

  test('a bumped session version ends the session, on the API and on pages', async () => {
    const user = await userApi();
    expect((await user.raw.get('/api/integrations')).status()).toBe(200);
    await db.execute('UPDATE users SET session_version = session_version + 1 WHERE email = ?', [user.email]);
    expect((await user.raw.get('/api/integrations')).status()).toBe(401);
    const page = await user.raw.get('/pages/new', { headers: { accept: 'text/html' }, maxRedirects: 0 });
    expect(page.headers().location).toContain('/login?reason=expired');
    await user.dispose();
  });

  test('a changed role counts from the next request, with the same token', async () => {
    const owner = await userApi();
    const page = await owner.post<{ id: number }>('/api/pages', { title: unique('Role test'), content: 'x' });
    const other = await userApi();
    const rename = () => other.raw.put(`/api/pages/${page.id}`, { data: { title: 'Renamed' } });
    expect((await rename()).status()).toBe(403);
    await db.execute("UPDATE users SET role = 'admin' WHERE email = ?", [other.email]);
    expect((await rename()).status()).toBe(200);
    await db.execute("UPDATE users SET role = 'user' WHERE email = ?", [other.email]);
    expect((await rename()).status()).toBe(403);
    await owner.dispose();
    await other.dispose();
  });
});
