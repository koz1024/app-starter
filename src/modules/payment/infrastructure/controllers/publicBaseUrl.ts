import type { Request } from 'express';

/**
 * The origin to hand the payment provider for its return URLs: `PUBLIC_BASE_URL` when set,
 * else the one the request reached us at (behind a proxy: the forwarded protocol and host).
 */
export function publicBaseUrl(req: Request): string {
  const configured = process.env.PUBLIC_BASE_URL?.trim().replace(/\/+$/, '');
  if (configured) return configured;
  const proto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0] ?? req.protocol;
  const host = req.headers['x-forwarded-host'] ?? req.headers.host ?? 'localhost';
  return `${proto}://${host}`;
}
