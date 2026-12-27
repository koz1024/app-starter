import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  UseInterceptors,
} from '@nestjs/common';
import { switchMap } from 'rxjs/operators';
import type { Response, Request } from 'express';
import fs from 'fs/promises';
import path from 'path';
import type { JwtUser } from '../auth/JwtUser';

function readTemplate(templatePath: string): Promise<string> {
  // __dirname equiv: <root>/src/shared/ui → modules are two levels up
  const fullPath = path.join(
    import.meta.dirname,
    '..', '..', 'modules',
    `${templatePath}.hbs`,
  );
  return fs.readFile(fullPath, 'utf8');
}

export function promisifiedRender(
  res: Response,
  view: string,
  data: Record<string, unknown>,
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    res.render(view, data, (err: Error | null, html: string) => {
      if (err) return reject(err);
      resolve(html);
    });
  });
}

function resolvePath(data: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, key) => {
    if (acc == null) return undefined;
    return (acc as Record<string, unknown>)[key];
  }, data);
}

// Resolves `${page.title}`-style placeholders against the handler's returned data.
function interpolate(template: string, data: Record<string, unknown>): string {
  if (!template) return template;
  return template.replace(/\$\{\s*([\w.]+)\s*\}/g, (_match, path: string) => {
    const value = resolvePath(data, path);
    return value == null ? '' : String(value);
  });
}

// Shrinks the signed-in user down to the subset views are allowed to see.
// `label` is what the shell shows: the name, else the email.
export function toViewUser(jwtUser: JwtUser | undefined) {
  return jwtUser
    ? {
        id: jwtUser.sub,
        email: jwtUser.email,
        role: jwtUser.role,
        isAdmin: jwtUser.role === 'admin',
        timezone: jwtUser.timezone,
        label: jwtUser.name || jwtUser.email,
      }
    : null;
}

export type RenderedRequest = Request & { renderLayout?: string };

/**
 * Return this from a `@RenderX` handler instead of view data to redirect rather than render —
 * e.g. a list that has a single entry and goes straight to it. A full-page request gets a plain
 * redirect, an HTMX one the same `HX-Location` swap the mutation handlers use.
 */
export class RenderRedirect {
  constructor(readonly path: string) {}
}

/**
 * Return this from a `@RenderX` handler to render another template than the decorator's: for a
 * route whose view is chosen at run time (e.g. a home page registered by a module). Both render
 * paths use `template`; `title` (with `${path}` placeholders against `data`) replaces the
 * decorator's title.
 */
export class RenderView {
  constructor(
    readonly template: string,
    readonly data: Record<string, unknown>,
    readonly title = '',
  ) {}
}

/**
 * Pass the relative template path, e.g. 'cms/views/pageList'.
 * Full-page SSR renders the HBS template with the main layout.
 * HTMX requests receive { template, data } JSON; the client-side
 * hybrid-render extension compiles it with Handlebars.
 *
 * `title` becomes `pageTitle` in the view data and may reference the
 * handler's returned data via `${path.to.value}` (e.g. '${page.title}').
 * The current user (loaded by RolesGuard) is also injected
 * automatically as `user`, so handlers don't need to pass it themselves.
 */
export function RenderX(templatePath: string, title: string = '', layoutPath: string = 'layouts/main') {
  @Injectable()
  class HybridRenderInterceptor implements NestInterceptor {
    async intercept(context: ExecutionContext, next: CallHandler) {
      const ctx = context.switchToHttp();
      const request = ctx.getRequest<Request>();
      (request as RenderedRequest).renderLayout = layoutPath;
      const response = ctx.getResponse<Response>();
      const isHtmx = request.headers['hx-request'] === 'true';

      return next.handle().pipe(
        switchMap(async (returned: Record<string, unknown> | RenderRedirect | RenderView) => {
          if (returned instanceof RenderRedirect) {
            if (!isHtmx) return response.redirect(returned.path);
            response.setHeader('HX-Location', JSON.stringify({ path: returned.path, target: '#main', swap: 'innerHTML' }));
            return response.status(200).send('');
          }
          const view = returned instanceof RenderView ? returned : new RenderView(templatePath, returned, title);
          const viewData = {
            ...view.data,
            user: toViewUser((request as unknown as { user?: JwtUser }).user),
            pageTitle: interpolate(view.title, view.data),
          };
          if (isHtmx) {
            const template = await readTemplate(view.template);
            return response.json({ template, data: viewData });
          }
          const html = await promisifiedRender(response, view.template, {
            ...viewData,
            layout: layoutPath,
          });
          return response.send(html);
        }),
      );
    }
  }
  return UseInterceptors(HybridRenderInterceptor);
}
