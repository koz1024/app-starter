/**
 * Constants of the throwaway verification environment (see scripts/verify.ts), shared with
 * the e2e runner and playwright.config.ts. Nothing here reads `.env`: the environment is
 * built explicitly so that no one's real database or secrets can leak into a run.
 *
 * Names come from the `package.json` name, and ports from `VERIFY_DB_PORT` / `VERIFY_APP_PORT`
 * (defaults 3307 and 3999), so two projects on one machine don't collide.
 */
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '../..');
export const STATE_DIR = path.join(ROOT, '.verify');

const packageName = String(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).name ?? 'app')
  .replace(/^@[^/]+\//, '')
  .toLowerCase();

function portFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`${name} must be a port number, got "${raw}"`);
  return port;
}

/** Docker container name: letters, digits, `_`, `.` and `-`. */
export const CONTAINER = `${packageName.replace(/[^a-z0-9_.-]/g, '-')}-verify-mysql`;
/** MySQL database name: letters, digits and `_`. */
export const DB_NAME = packageName.replace(/[^a-z0-9_]/g, '_');
export const DB_PORT = portFromEnv('VERIFY_DB_PORT', 3307);
export const APP_PORT = portFromEnv('VERIFY_APP_PORT', 3999);
export const DATABASE_URL = `mysql://root:verify@127.0.0.1:${DB_PORT}/${DB_NAME}`;
export const ADMIN_EMAIL = 'admin@example.com';
export const ADMIN_PASSWORD = 'change-me-123';
export const BASE_URL = `http://localhost:${APP_PORT}`;

/** A fixed throwaway key: 32 bytes, base64. Never a real one. */
const SECRETS_KEY = Buffer.from('verify-secret-key-32-bytes-long!!'.slice(0, 32)).toString('base64');

/** What the app and its db scripts read, set explicitly on top of the caller's PATH etc. */
export function appEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NODE_ENV: 'development',
    PORT: String(APP_PORT),
    DATABASE_URL,
    JWT_SECRET: 'verify-secret',
    JWT_EXPIRES_IN: '1d',
    ADMIN_EMAIL,
    ADMIN_PASSWORD,
    PUBLIC_BASE_URL: BASE_URL,
    SECRETS_KEY,
  };
}
