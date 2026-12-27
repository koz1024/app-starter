import 'reflect-metadata';
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Body, Controller, Module, Post, Req } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { AddressInfo } from 'node:net';
import { allowLargeJson, isLargeJsonRequest } from '../largeJson';

const json = { 'content-type': 'application/json' };

describe('isLargeJsonRequest', () => {
  it('matches a path and what is below it, with or without a query', () => {
    assert.equal(isLargeJsonRequest({ url: '/api/docs', headers: json }, ['/api/docs']), true);
    assert.equal(isLargeJsonRequest({ url: '/api/docs/5?x=1', headers: json }, ['/api/docs']), true);
  });

  it('matches no other path, and no other content type', () => {
    assert.equal(isLargeJsonRequest({ url: '/api/docsx', headers: json }, ['/api/docs']), false);
    assert.equal(isLargeJsonRequest({ url: '/api/pages', headers: json }, ['/api/docs']), false);
    assert.equal(isLargeJsonRequest({ url: '/api/docs', headers: { 'content-type': 'text/plain' } }, ['/api/docs']), false);
  });
});

@Controller()
class EchoController {
  @Post(['api/docs', 'api/other', 'form'])
  echo(@Body() body: { t: string }, @Req() req: { rawBody?: Buffer }) {
    return { length: body.t.length, raw: req.rawBody?.length ?? null };
  }
}

@Module({ controllers: [EchoController] })
class EchoModule {}

describe('allowLargeJson in a Nest app', () => {
  let app: NestExpressApplication;
  let base: string;
  const big = JSON.stringify({ t: 'a'.repeat(200 * 1024) });
  const post = (path: string, body: string, headers: Record<string, string> = json) => fetch(base + path, { method: 'POST', headers, body });

  before(async () => {
    app = await NestFactory.create<NestExpressApplication>(EchoModule, { rawBody: true, logger: false });
    allowLargeJson(app, ['/api/docs'], '1mb');
    await app.listen(0);
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });
  after(() => app.close());

  it('takes a large body under the given path only', async () => {
    assert.equal((await post('/api/docs', big)).status, 201);
    assert.equal((await post('/api/other', big)).status, 413);
  });

  it('still has a limit under the given path', async () => {
    assert.equal((await post('/api/docs', JSON.stringify({ t: 'a'.repeat(1100 * 1024) }))).status, 413);
  });

  it('keeps the raw body, which the payment webhook needs, on both kinds of path', async () => {
    assert.deepEqual(await (await post('/api/docs', big)).json(), { length: 200 * 1024, raw: big.length });
    assert.deepEqual(await (await post('/api/other', '{"t":"abc"}')).json(), { length: 3, raw: 11 });
  });

  it('keeps posted forms working', async () => {
    const res = await post('/form', 't=abcd', { 'content-type': 'application/x-www-form-urlencoded' });
    assert.equal((await res.json()).length, 4);
  });
});
