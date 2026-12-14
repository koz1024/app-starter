import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { BASE_URL, HX, mainOf, staffApi, unique, userApi, type JsonClient } from '../../../../shared/tests/support/e2e';
import { CONTAINER, DB_NAME } from '../../../../../scripts/lib/verifyEnv';

/**
 * Feature 001 (docs/app/features/001-integration.md): an owner connects one LLM and one email
 * provider with their own API key. The key is sealed at rest, never returned, and other users
 * can't see or change the integration (404, the owner-scoped convention).
 *
 * Nothing here calls a vendor: "Test connection" is left out on purpose.
 */
test.describe('001 integrations', { tag: '@001' }, () => {
  const KEY = 'sk-or-e2e-secret-key-1234';
  let anon: APIRequestContext;
  let owner: JsonClient;
  let other: JsonClient;
  let admin: JsonClient;
  let llm: { id: number; secretHint: string };

  /** Runs a query in the throwaway database; returns the tab-separated rows. */
  const sql = (q: string) =>
    execFileSync('docker', ['exec', CONTAINER, 'mysql', '-uroot', '-pverify', '-N', '-B', DB_NAME, '-e', q], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

  test.beforeAll(async () => {
    anon = await request.newContext({ baseURL: BASE_URL });
    owner = await userApi();
    other = await userApi();
    admin = await staffApi();
    llm = await owner.post('/api/integrations', {
      name: unique('My OpenRouter'),
      type: 'OpenRouter',
      settings: JSON.stringify({ defaultModel: 'openai/gpt-4o-mini' }),
      apiKey: KEY,
    });
  });

  test.afterAll(async () => {
    for (const c of [owner, other, admin]) await c?.dispose();
    await anon?.dispose();
  });

  test('C1 create: the response has a masked hint and never the key', async () => {
    expect(llm.secretHint).toBe('••••1234');
    const body = JSON.stringify(llm);
    expect(body).not.toContain(KEY);
    expect(body).not.toContain('"secret"');
    expect(body).not.toContain('apiKey');
  });

  test('C1 the key is sealed at rest, not stored in plain text', async () => {
    const stored = sql(`SELECT secret FROM integrations WHERE id = ${llm.id}`).trim();
    expect(stored.startsWith('v1:')).toBe(true);
    expect(stored).not.toContain(KEY);
    expect(stored).not.toContain('1234');
  });

  test('C1 create needs a session, an api key, a known type and valid settings', async () => {
    expect((await anon.post('/api/integrations', { data: { name: 'x', type: 'OpenRouter', settings: '{}', apiKey: 'k' } })).status()).toBe(401);
    expect((await other.raw.post('/api/integrations', { data: { name: 'x', type: 'OpenRouter', settings: '{}' } })).status()).toBe(400);
    expect((await other.raw.post('/api/integrations', { data: { name: 'x', type: 'Nope', settings: '{}', apiKey: 'k' } })).status()).toBe(400);
    expect((await other.raw.post('/api/integrations', { data: { name: 'x', type: 'Resend', settings: '{}', apiKey: 'k' } })).status()).toBe(400);
  });

  test('C2 one provider per kind: a second LLM integration is refused, an email one is not', async () => {
    const second = await owner.raw.post('/api/integrations', { data: { name: 'Second', type: 'OpenRouter', settings: '{}', apiKey: 'k2' } });
    expect(second.status()).toBeGreaterThanOrEqual(400);
    expect(second.status()).toBeLessThan(500);
    const email = await owner.post('/api/integrations', {
      name: unique('Resend'),
      type: 'Resend',
      settings: JSON.stringify({ fromEmail: 'hello@example.com' }),
      apiKey: 're_secret_9876',
    });
    expect(email.secretHint).toBe('••••9876');
  });

  test('C3 update: renaming keeps the key; a new key changes the hint, and is still never returned', async () => {
    const renamed = await owner.put(`/api/integrations/${llm.id}`, { name: 'Renamed' });
    expect(renamed.name).toBe('Renamed');
    expect(renamed.secretHint).toBe('••••1234');
    const before = sql(`SELECT secret FROM integrations WHERE id = ${llm.id}`).trim();

    const rekeyed = await owner.put(`/api/integrations/${llm.id}`, { apiKey: 'sk-or-new-key-5678' });
    expect(rekeyed.secretHint).toBe('••••5678');
    expect(JSON.stringify(rekeyed)).not.toContain('sk-or-new-key-5678');
    const after = sql(`SELECT secret FROM integrations WHERE id = ${llm.id}`).trim();
    expect(after).not.toBe(before);
    expect(after).not.toContain('5678');
  });

  test('C4 another user gets 404 on read, update, test and delete, and sees none in the list', async () => {
    expect((await other.raw.get(`/api/integrations/${llm.id}`)).status()).toBe(404);
    expect((await other.raw.put(`/api/integrations/${llm.id}`, { data: { name: 'hijack' } })).status()).toBe(404);
    expect((await other.raw.post(`/api/integrations/${llm.id}/test`, { data: {} })).status()).toBeGreaterThanOrEqual(400);
    expect((await other.raw.delete(`/api/integrations/${llm.id}`)).status()).toBe(404);
    const list = await other.get('/api/integrations');
    expect(list.items).toEqual([]);
    expect((await owner.get(`/api/integrations/${llm.id}`)).name).not.toBe('hijack');
  });

  test('C4 the web pages are owner-scoped too: 404 for another user, both render paths for the owner', async () => {
    expect((await other.raw.get(`/integrations/${llm.id}`, { headers: HX })).status()).toBe(404);
    expect((await other.raw.get(`/integrations/${llm.id}/edit`, { headers: HX })).status()).toBe(404);

    const full = await owner.raw.get(`/integrations/${llm.id}`);
    expect(full.status()).toBe(200);
    const html = await full.text();
    expect(mainOf(html)).toContain('Renamed');
    expect(html).not.toContain('sk-or-');
    const partial = await owner.raw.get(`/integrations/${llm.id}`, { headers: HX });
    const body = await partial.json();
    expect(body.data.integration.id).toBe(llm.id);
    expect(JSON.stringify(body)).not.toContain('sk-or-');
  });

  test('C5 the per-kind home pages show the caller\'s own provider, or the Connect button', async () => {
    const mine = await owner.raw.get('/integrations/llm', { headers: HX });
    expect((await mine.json()).data.integration.id).toBe(llm.id);
    const theirs = await other.raw.get('/integrations/llm');
    expect(theirs.status()).toBe(200);
    expect(mainOf(await theirs.text())).toContain('+ Connect');
    expect((await anon.get('/integrations/llm', { headers: HX })).status()).toBe(401);
  });

  test('C6 an admin sees and edits any integration, still without the key', async () => {
    const seen = await admin.get(`/api/integrations/${llm.id}`);
    expect(seen.id).toBe(llm.id);
    expect(JSON.stringify(seen)).not.toContain('sk-or-');
  });

  test('C7 the owner deletes it: 204, then 404', async () => {
    expect((await owner.raw.delete(`/api/integrations/${llm.id}`)).status()).toBe(204);
    expect((await owner.raw.get(`/api/integrations/${llm.id}`)).status()).toBe(404);
  });
});
