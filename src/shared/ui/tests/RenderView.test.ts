import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { of, lastValueFrom } from 'rxjs';
import { RenderX, RenderView, RenderRedirect } from '../render-x.interceptor';

class Host {
  @RenderX('decorator/views/page', 'Decorator ${name}')
  handler() {
    return {};
  }
}

function interceptorClass(): new () => { intercept(ctx: unknown, next: unknown): Promise<any> } {
  return Reflect.getMetadata('__interceptors__', Host.prototype.handler)[0];
}

function run(returned: unknown, hx: boolean) {
  const rendered: { view?: string; data?: Record<string, any> } = {};
  const sent: { json?: any; html?: string; redirect?: string } = {};
  const res = {
    render: (view: string, data: Record<string, any>, cb: (e: null, html: string) => void) => {
      rendered.view = view;
      rendered.data = data;
      cb(null, '<html/>');
    },
    send: (html: string) => (sent.html = html),
    json: (body: unknown) => (sent.json = body),
    redirect: (p: string) => (sent.redirect = p),
    setHeader: () => undefined,
    status: () => res,
  };
  const req = { headers: hx ? { 'hx-request': 'true' } : {}, user: undefined };
  const ctx = { switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }) };
  const obs = new (interceptorClass())().intercept(ctx, { handle: () => of(returned) });
  return obs.then((o) => lastValueFrom(o)).then(() => ({ rendered, sent }));
}

describe('RenderView', () => {
  it('renders its own template with its own title on a full-page request', async () => {
    const { rendered } = await run(new RenderView('agenda/views/agendaPage', { name: 'x' }, 'Agenda ${name}'), false);
    assert.equal(rendered.view, 'agenda/views/agendaPage');
    assert.equal(rendered.data?.pageTitle, 'Agenda x');
  });

  it('sends its own template on an HTMX request', async () => {
    const { sent } = await run(new RenderView('auth/views/landing', { a: 1 }, 'T'), true);
    assert.ok(typeof sent.json.template === 'string' && sent.json.template.length > 0);
    assert.equal(sent.json.data.a, 1);
    assert.equal(sent.json.data.pageTitle, 'T');
  });

  it('plain data still uses the decorator template and title', async () => {
    const { rendered } = await run({ name: 'd' }, false);
    assert.equal(rendered.view, 'decorator/views/page');
    assert.equal(rendered.data?.pageTitle, 'Decorator d');
  });

  it('a redirect is still a redirect', async () => {
    const { sent } = await run(new RenderRedirect('/x'), false);
    assert.equal(sent.redirect, '/x');
  });
});
