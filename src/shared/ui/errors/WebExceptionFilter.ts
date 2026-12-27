import {
  ArgumentsHost,
  Catch,
  HttpException,
  Logger,
  NotFoundException,
  type LoggerService,
} from '@nestjs/common';
import { BaseExceptionFilter, type HttpAdapterHost } from '@nestjs/core';
import type { Response } from 'express';
import type { JwtUser } from '../../auth/JwtUser';
import type { Sessions } from '../../auth/Sessions';
import { extractToken } from '../../auth/extractToken';
import { pathOfUrl, safeReturnTo } from '../../auth/returnTo';
import { classifyRequest } from './classifyRequest';
import { GENERIC_ERROR, PAGE_NOT_FOUND } from './messages';
import type { WebErrorRealm, WebErrorRealms } from './WebErrorRealms';
import { promisifiedRender, toViewUser, type RenderedRequest } from '../render-x.interceptor';

type HttpServer = HttpAdapterHost['httpAdapter'];
type ErrorRequest = RenderedRequest & { user?: JwtUser };

/**
 * Decides the *shape* of an error response, never its status. `/api/*`, HTMX requests and
 * clients that don't accept HTML get Nest's JSON; a browser navigation gets a 401 redirect to
 * the realm's login or an HTML error page. See docs/system/WEB.md.
 */
@Catch()
export class WebExceptionFilter extends BaseExceptionFilter {
  constructor(
    private readonly realms: WebErrorRealms,
    private readonly sessions: Pick<Sessions, 'authenticate'>,
    applicationRef?: HttpServer,
    private readonly logger: Pick<LoggerService, 'error'> = new Logger('ExceptionsHandler'),
  ) {
    super(applicationRef);
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    void this.respond(exception, host).catch((err) => {
      this.logger.error(err);
      try {
        const res = host.switchToHttp().getResponse<Response>();
        if (!res.headersSent) res.status(500).end();
      } catch {
        // nothing left to answer with
      }
    });
  }

  async respond(exception: unknown, host: ArgumentsHost): Promise<void> {
    const req = host.switchToHttp().getRequest<ErrorRequest>();
    const res = host.switchToHttp().getResponse<Response>();
    const status = statusOf(exception);
    const kind = classifyRequest(req);
    if (kind === 'api' || kind === 'data') return super.catch(exception, host);
    const realm = this.realms.resolve(req.path);
    if (kind === 'htmx') {
      if (status === 401) {
        res.setHeader(
          'HX-Redirect',
          realm.unauthenticatedPath(safeReturnTo(pathOfUrl(req.headers['hx-current-url']))),
        );
      }
      return super.catch(exception, host);
    }
    if (res.headersSent) {
      res.end();
      return;
    }
    if (status === 401) {
      res.redirect(realm.unauthenticatedPath(req.method === 'GET' ? safeReturnTo(req.originalUrl) : null));
      return;
    }
    if (!(exception instanceof HttpException)) this.logger.error(exception);
    const message = clientMessage(exception, status);
    const data =
      req.renderLayout === 'layouts/bare'
        ? { status, message, homeHref: '/', user: null, pageTitle: String(status), layout: 'layouts/plain' }
        : await this.realmPageData(realm, req, status, message);
    let html: string;
    try {
      html = await promisifiedRender(res, 'errors/error', data);
    } catch (err) {
      this.logger.error(err);
      html = fallbackHtml(status, message);
    }
    res.status(status).type('html').send(html);
  }

  private async realmPageData(realm: WebErrorRealm, req: ErrorRequest, status: number, message: string) {
    const viewer = await this.viewer(req);
    const member = viewer !== null && realm.isMember(viewer);
    let context: Record<string, unknown> = {};
    if (realm.context) {
      try {
        context = await realm.context(req.hostname);
      } catch {
        context = {};
      }
    }
    return {
      ...context,
      status,
      message,
      homeHref: realm.homeHref(member),
      user: member ? toViewUser(viewer) : null,
      pageTitle: String(status),
      layout: realm.layout,
    };
  }

  // The guard never ran on an unmatched URL, so read the token here to give a logged-in user the shell.
  // Any failure (including the database being down) means "no viewer", so an error page still renders.
  private async viewer(req: ErrorRequest): Promise<JwtUser | null> {
    if (req.user) return req.user;
    const token = extractToken(req);
    if (!token) return null;
    try {
      return await this.sessions.authenticate(token);
    } catch {
      return null;
    }
  }
}

function statusOf(e: unknown): number {
  if (e instanceof HttpException) return e.getStatus();
  const s = (e as { statusCode?: unknown } | null)?.statusCode;
  if (typeof s === 'number' && s >= 400 && s <= 599) return s;
  return 500;
}

const nonBlank = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

function clientMessage(e: unknown, status: number): string {
  if (status >= 500) return GENERIC_ERROR;
  if (e instanceof NotFoundException && /^Cannot [A-Z]+ \//.test(e.message)) return PAGE_NOT_FOUND;
  if (e instanceof HttpException) {
    const body = e.getResponse();
    if (nonBlank(body)) return body;
    const m = (body as { message?: unknown } | null)?.message;
    if (nonBlank(m)) return m;
    if (Array.isArray(m)) {
      const first = m.find((x) => typeof x === 'string');
      if (first !== undefined) return first;
    }
    if (nonBlank(e.message)) return e.message;
    return GENERIC_ERROR;
  }
  const m = (e as { message?: unknown } | null)?.message;
  return nonBlank(m) ? m : GENERIC_ERROR;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function fallbackHtml(status: number, message: string): string {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${status}</title><h1>${status}</h1><p>${escapeHtml(message)}</p></html>`;
}
