import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { OpenRouterGateway } from '../../application/gateways/OpenRouterGateway';
import { ResendGateway } from '../../application/gateways/ResendGateway';
import { MailgunGateway } from '../../application/gateways/MailgunGateway';
import { EmailSender } from '../../application/services/EmailSender';

type FetchCall = { url: string; init: RequestInit };

let calls: FetchCall[];
let respond: (call: FetchCall) => Response;
const realFetch = globalThis.fetch;

beforeEach(() => {
  calls = [];
  respond = () => new Response('{}', { status: 200 });
  globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
    const call = { url: url.toString(), init };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('OpenRouterGateway', () => {
  it('posts messages, model and attribution headers, and parses the reply', async () => {
    respond = () => new Response(JSON.stringify({
      model: 'openai/gpt-4o-mini',
      choices: [{ message: { content: 'Hello there' } }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    }), { status: 200 });

    const result = await new OpenRouterGateway().complete({ apiKey: 'sk-or-x' }, {
      model: 'openai/gpt-4o-mini',
      messages: [{ role: 'user', content: 'Hi' }],
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal((calls[0].init.headers as Record<string, string>).Authorization, 'Bearer sk-or-x');
    const body = JSON.parse(calls[0].init.body as string);
    assert.equal(body.model, 'openai/gpt-4o-mini');
    assert.deepEqual(body.messages, [{ role: 'user', content: 'Hi' }]);

    assert.equal(result.text, 'Hello there');
    assert.deepEqual(result.usage, { promptTokens: 10, completionTokens: 5, totalTokens: 15 });
  });

  it('aborts the request after a caller-supplied timeout', async () => {
    await new OpenRouterGateway().complete({ apiKey: 'sk-or-x' }, {
      model: 'x', messages: [], timeoutMs: 20,
    }).catch(() => {});
    const signal = calls[0].init.signal as AbortSignal;
    assert.equal(signal.aborted, false);
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(signal.aborted, true);
  });

  it('maps a 401 to a clear "bad key" error', async () => {
    respond = () => new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), { status: 401 });
    await assert.rejects(
      () => new OpenRouterGateway().complete({ apiKey: 'bad' }, { model: 'x', messages: [] }),
      /rejected the API key/,
    );
  });

  it('maps a 402 to an "out of credits" error', async () => {
    respond = () => new Response(JSON.stringify({ error: { message: 'insufficient credits' } }), { status: 402 });
    await assert.rejects(
      () => new OpenRouterGateway().complete({ apiKey: 'x' }, { model: 'x', messages: [] }),
      /out of credits/,
    );
  });

  it('maps a 429 to a rate-limit error', async () => {
    respond = () => new Response(JSON.stringify({ error: { message: 'slow down' } }), { status: 429 });
    await assert.rejects(
      () => new OpenRouterGateway().complete({ apiKey: 'x' }, { model: 'x', messages: [] }),
      /rate limit/,
    );
  });

  it('verify() hits the auth/key endpoint', async () => {
    await new OpenRouterGateway().verify({ apiKey: 'sk-or-x' });
    assert.equal(calls[0].url, 'https://openrouter.ai/api/v1/auth/key');
  });
});

describe('ResendGateway', () => {
  it('sends a JSON body with a composed From header and base64 attachment', async () => {
    respond = () => new Response(JSON.stringify({ id: 'msg_123' }), { status: 200 });

    const result = await new ResendGateway().send(
      { apiKey: 'resend-key', fromEmail: 'hi@x.com', fromName: 'X Co' },
      {
        to: 'user@example.com',
        subject: 'Hello',
        text: 'Body text',
        attachments: [{ fileName: 'report.pdf', contentType: 'application/pdf', content: Buffer.from('pdf-bytes') }],
      },
    );

    assert.equal(calls[0].url, 'https://api.resend.com/emails');
    assert.equal((calls[0].init.headers as Record<string, string>).Authorization, 'Bearer resend-key');
    const body = JSON.parse(calls[0].init.body as string);
    assert.equal(body.from, 'X Co <hi@x.com>');
    assert.deepEqual(body.to, ['user@example.com']);
    assert.equal(body.attachments[0].filename, 'report.pdf');
    assert.equal(body.attachments[0].content, Buffer.from('pdf-bytes').toString('base64'));
    assert.equal(result.providerMessageId, 'msg_123');
  });

  it('sends extra message headers as a headers object, and none when there are none', async () => {
    respond = () => new Response(JSON.stringify({ id: 'msg_1' }), { status: 200 });
    const headers = { 'List-Unsubscribe': '<https://x.test/u>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };

    await new ResendGateway().send({ apiKey: 'k', fromEmail: 'hi@x.com' }, { to: 'u@x.com', subject: 's', text: 't', headers });
    await new ResendGateway().send({ apiKey: 'k', fromEmail: 'hi@x.com' }, { to: 'u@x.com', subject: 's', text: 't' });

    assert.deepEqual(JSON.parse(calls[0].init.body as string).headers, headers);
    assert.equal('headers' in JSON.parse(calls[1].init.body as string), false);
  });

  it('maps a 401/403 to a clear "bad key" error', async () => {
    respond = () => new Response(JSON.stringify({ message: 'invalid key' }), { status: 403 });
    await assert.rejects(
      () => new ResendGateway().send({ apiKey: 'x', fromEmail: 'a@b.com' }, { to: 'u@x.com', subject: 's' }),
      /rejected the API key/,
    );
  });
});

describe('MailgunGateway', () => {
  it('posts multipart form data with Basic auth to the US endpoint by default', async () => {
    respond = () => new Response(JSON.stringify({ id: 'mg_1' }), { status: 200 });

    const result = await new MailgunGateway().send(
      { apiKey: 'mg-key', domain: 'mg.x.com', fromEmail: 'hi@x.com' },
      { to: 'user@example.com', subject: 'Hello', text: 'Body' },
    );

    assert.equal(calls[0].url, 'https://api.mailgun.net/v3/mg.x.com/messages');
    assert.equal((calls[0].init.headers as Record<string, string>).Authorization, `Basic ${Buffer.from('api:mg-key').toString('base64')}`);
    const form = calls[0].init.body as FormData;
    assert.equal(form.get('to'), 'user@example.com');
    assert.equal(form.get('from'), 'hi@x.com');
    assert.equal(result.providerMessageId, 'mg_1');
  });

  it('uses the EU endpoint when region is "eu"', async () => {
    respond = () => new Response(JSON.stringify({ id: 'mg_1' }), { status: 200 });
    await new MailgunGateway().send(
      { apiKey: 'mg-key', domain: 'mg.x.com', region: 'eu', fromEmail: 'hi@x.com' },
      { to: 'user@example.com', subject: 'Hello' },
    );
    assert.equal(calls[0].url, 'https://api.eu.mailgun.net/v3/mg.x.com/messages');
  });

  it('attaches files as part of the multipart body', async () => {
    respond = () => new Response(JSON.stringify({ id: 'mg_1' }), { status: 200 });
    await new MailgunGateway().send(
      { apiKey: 'mg-key', domain: 'mg.x.com', fromEmail: 'hi@x.com' },
      {
        to: 'user@example.com',
        subject: 'Hello',
        attachments: [{ fileName: 'report.pdf', contentType: 'application/pdf', content: Buffer.from('pdf-bytes') }],
      },
    );
    const form = calls[0].init.body as FormData;
    const attachment = form.get('attachment') as File;
    assert.equal(attachment.name, 'report.pdf');
  });

  it('sends extra message headers as h:<Name> fields', async () => {
    respond = () => new Response(JSON.stringify({ id: 'mg_1' }), { status: 200 });
    await new MailgunGateway().send(
      { apiKey: 'mg-key', domain: 'mg.x.com', fromEmail: 'hi@x.com' },
      {
        to: 'user@example.com',
        subject: 'Hello',
        headers: { 'List-Unsubscribe': '<https://x.test/u>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      },
    );
    const form = calls[0].init.body as FormData;
    assert.equal(form.get('h:List-Unsubscribe'), '<https://x.test/u>');
    assert.equal(form.get('h:List-Unsubscribe-Post'), 'List-Unsubscribe=One-Click');
  });

  it('maps a 401 to a clear error naming key or domain', async () => {
    respond = () => new Response(JSON.stringify({ message: 'Forbidden' }), { status: 401 });
    await assert.rejects(
      () => new MailgunGateway().send({ apiKey: 'x', domain: 'mg.x.com', fromEmail: 'a@b.com' }, { to: 'u@x.com', subject: 's' }),
      /rejected the API key or domain/,
    );
  });
});

describe('EmailSender', () => {
  it('passes the message headers on to the gateway (013 criterion 7)', async () => {
    respond = () => new Response(JSON.stringify({ id: 'msg_1' }), { status: 200 });
    const resolver = { resolve: async () => ({ type: 'Resend', config: { apiKey: 'k', fromEmail: 'hi@x.com' } }) };
    const headers = { 'List-Unsubscribe': '<https://x.test/u>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };

    await new EmailSender(resolver as never).send({ ownerId: 1, to: 'u@x.com', subject: 's', text: 't', headers });

    assert.deepEqual(JSON.parse(calls[0].init.body as string).headers, headers);
  });
});
