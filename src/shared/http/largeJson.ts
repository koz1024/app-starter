import type { NestExpressApplication } from '@nestjs/platform-express';
import type { IncomingMessage } from 'node:http';

/** True for a JSON request whose path is one of `paths` or below it. */
export function isLargeJsonRequest(req: Pick<IncomingMessage, 'url' | 'headers'>, paths: readonly string[]): boolean {
  const type = String(req.headers['content-type'] ?? '').toLowerCase();
  if (!type.includes('json')) return false;
  const path = (req.url ?? '').split('?')[0];
  return paths.some((p) => path === p || path.startsWith(`${p}/`));
}

/**
 * Raises the JSON body limit to `limit` for requests under `paths`; everything else keeps the
 * default limit. Both parsers are registered here, because Nest's own default parser is dropped
 * as soon as one is registered by hand. Call it before `listen`.
 */
export function allowLargeJson(app: NestExpressApplication, paths: readonly string[], limit: string): void {
  app.useBodyParser('json', { limit, type: (req: IncomingMessage) => isLargeJsonRequest(req, paths) });
  app.useBodyParser('json');
}
