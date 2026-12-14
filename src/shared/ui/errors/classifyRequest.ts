import type { IncomingHttpHeaders } from 'http';

export type WebRequestKind = 'api' | 'htmx' | 'page' | 'data';

/** How an error should be answered: JSON API, HTMX swap, browser navigation, or any other client. */
export function classifyRequest(req: { path: string; headers: IncomingHttpHeaders }): WebRequestKind {
  if (req.path === '/api' || req.path.startsWith('/api/')) return 'api';
  if (req.headers['hx-request'] === 'true') return 'htmx';
  const accept = req.headers.accept;
  if (typeof accept === 'string' && accept.includes('text/html')) return 'page';
  return 'data';
}
