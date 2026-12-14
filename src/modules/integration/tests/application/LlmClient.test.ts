import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { LlmClient } from '../../application/services/LlmClient';
import type { IntegrationResolver } from '../../application/services/IntegrationResolver';

type FetchCall = { url: string; init: RequestInit };

let calls: FetchCall[];
const realFetch = globalThis.fetch;

const resolver = {
  resolve: async () => ({
    source: 'owner', integrationId: 1, type: 'OpenRouter', config: { apiKey: 'sk-or-x', defaultModel: 'default/model' },
  }),
} as unknown as IntegrationResolver;

beforeEach(() => {
  calls = [];
  globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
    calls.push({ url: url.toString(), init });
    return new Response(JSON.stringify({
      model: 'default/model',
      choices: [{ message: { content: 'Hi' } }],
      usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 },
    }), { status: 200 });
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('LlmClient', () => {
  it('returns the provider’s token usage alongside the text', async () => {
    const result = await new LlmClient(resolver).complete({
      ownerId: 1, model: 'x/y', messages: [{ role: 'user', content: 'Hello' }],
    });
    assert.equal(result.text, 'Hi');
    assert.deepEqual(result.usage, { promptTokens: 7, completionTokens: 3, totalTokens: 10 });
  });

  it('passes the caller’s timeout down to the provider request', async () => {
    await new LlmClient(resolver).complete({ ownerId: 1, messages: [], timeoutMs: 20 });
    const signal = calls[0].init.signal as AbortSignal;
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(signal.aborted, true, 'a 20 ms timeout must have fired, not the gateway’s 60 s default');
  });

  it('falls back to the integration’s default model when none is given', async () => {
    await new LlmClient(resolver).complete({ ownerId: 1, messages: [] });
    assert.equal(JSON.parse(calls[0].init.body as string).model, 'default/model');
  });
});
