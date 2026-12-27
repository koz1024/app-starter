/**
 * Helpers for end-to-end specs (`src/modules/<module>/tests/e2e/*.e2e.ts`), which Playwright runs
 * against the verification environment (`npm run verify:up`). Not a test file itself.
 *
 *   - `staffApi()`  the seeded admin, over JSON
 *   - `userApi()`   a freshly registered user (role `user`), over JSON
 *   - `HX`, `mainOf()` for asserting on the two render paths
 *   - `confirmIn()` presses a button that asks for confirmation and answers yes in the app's dialog
 */
import { expect, request, type APIRequestContext, type APIResponse, type Page } from '@playwright/test';

export const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3999';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@example.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'change-me-123';

/** A name that is unique per call, for anything with a unique constraint (slugs, emails). */
export function unique(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export class JsonClient {
  constructor(
    readonly context: APIRequestContext,
    /** The JWT this client sends, for tests that need it as a cookie. */
    readonly token: string | null = null,
  ) {}

  /** Parsed JSON body of a successful call; throws with the status and body otherwise. */
  private async ok<T>(res: APIResponse): Promise<T> {
    const text = await res.text();
    if (!res.ok()) throw new Error(`${res.url()} -> ${res.status()} ${text.slice(0, 300)}`);
    return (text ? JSON.parse(text) : undefined) as T;
  }
  get = <T = any>(url: string) => this.context.get(url).then((r) => this.ok<T>(r));
  post = <T = any>(url: string, data: unknown = {}) => this.context.post(url, { data }).then((r) => this.ok<T>(r));
  put = <T = any>(url: string, data: unknown) => this.context.put(url, { data }).then((r) => this.ok<T>(r));
  delete = (url: string) => this.context.delete(url).then((r) => this.ok<void>(r));
  /** The underlying context, for requests whose status or headers a test asserts on. */
  get raw(): APIRequestContext {
    return this.context;
  }
  dispose = () => this.context.dispose();
}

async function login(email: string, password: string): Promise<JsonClient> {
  const anon = await request.newContext({ baseURL: BASE_URL });
  const res = await anon.post('/api/auth/login', { data: { email, password } });
  if (!res.ok()) throw new Error(`login failed for ${email}: ${res.status()} ${await res.text()}`);
  const { token } = await res.json();
  await anon.dispose();
  return new JsonClient(
    await request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Authorization: `Bearer ${token}` } }),
    token,
  );
}

/** Logged in as the seeded admin. */
export function staffApi(): Promise<JsonClient> {
  return login(ADMIN_EMAIL, ADMIN_PASSWORD);
}

/** The password of every `userApi()` user. */
export const USER_PASSWORD = 'password-123';

/** Registers a new user (role `user`) and logs in as them; `timezone` is what the browser would send. */
export async function userApi(timezone?: string): Promise<JsonClient & { email: string }> {
  const email = `${unique('user')}@example.com`;
  const password = USER_PASSWORD;
  const anon = await request.newContext({ baseURL: BASE_URL });
  const res = await anon.post('/api/auth/register', { data: { email, password, timezone } });
  if (!res.ok()) throw new Error(`register failed: ${res.status()} ${await res.text()}`);
  await anon.dispose();
  return Object.assign(await login(email, password), { email });
}

/** What an `hx-request: true` request sends; the response is `{ template, data }` JSON. */
export const HX = { 'hx-request': 'true' } as const;

/** The `<main id="main">` of a full page: assert on this, not on the whole layout, so a failure stays short. */
export function mainOf(html: string): string {
  return /<main id="main"[^>]*>([\s\S]*?)<\/main>/.exec(html)?.[1] ?? html;
}

/**
 * Presses the button named `button` (the first one; exact text) and confirms the app's own confirmation
 * dialog ("OK" or the button's text). Fails when the browser's native dialog appears instead.
 */
export async function confirmIn(page: Page, button: string): Promise<void> {
  const native: string[] = [];
  const onDialog = (d: { message(): string; dismiss(): Promise<void> }) => {
    native.push(d.message());
    void d.dismiss();
  };
  page.on('dialog', onDialog);
  try {
    await page.getByRole('button', { name: button, exact: true }).first().click();
    const dialog = page.locator('#confirm-dialog');
    await expect(dialog, 'the app\'s confirmation dialog opens').toBeVisible();
    await dialog.locator('[data-confirm="yes"]').click();
    await expect(dialog).toBeHidden();
    expect(native, 'no native dialog').toEqual([]);
  } finally {
    page.off('dialog', onDialog);
  }
}
