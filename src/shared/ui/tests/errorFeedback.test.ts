import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { GENERIC_ERROR } from '../errors/messages';

const source = readFileSync(join(process.cwd(), 'web/js/error-feedback.js'), 'utf8');
const sandbox: { errorFeedback?: any } = {};
vm.runInNewContext(source, { window: sandbox });
const fb = sandbox.errorFeedback;
const GENERIC = 'Something went wrong. Please try again.';

describe('error-feedback.js messageFor', () => {
  it('4xx shows the server message', () => {
    assert.equal(fb.messageFor(404, '{"statusCode":404,"message":"Page #9 not found","error":"Not Found"}'), 'Page #9 not found');
    assert.equal(fb.messageFor(409, '{"message":"Page is not empty"}'), 'Page is not empty');
  });
  it('4xx with a list message shows its first entry', () => {
    assert.equal(fb.messageFor(400, '{"message":["a","b"]}'), 'a');
  });
  it('4xx without a text message is generic', () => {
    assert.equal(fb.messageFor(422, '{"errors":{"title":["Required"]}}'), GENERIC);
    assert.equal(fb.messageFor(400, '{"message":""}'), GENERIC);
    assert.equal(fb.messageFor(404, '<html>'), GENERIC);
    assert.equal(fb.messageFor(403, ''), GENERIC);
  });
  it('5xx is always generic, never the exception text', () => {
    assert.equal(fb.messageFor(500, '{"statusCode":500,"message":"Internal server error"}'), GENERIC);
    assert.equal(fb.messageFor(503, '{"message":"Upstream down"}'), GENERIC);
  });
  it('a 502 passes its message through, other 5xx stay generic', () => {
    assert.equal(fb.messageFor(502, '{"statusCode":502,"message":"The provider refused the request"}'), 'The provider refused the request');
    assert.equal(fb.messageFor(502, '<html>'), GENERIC);
    assert.equal(fb.messageFor(504, '{"message":"timeout"}'), GENERIC);
  });
  it('401, success and no-response statuses are not messages', () => {
    for (const s of [401, 200, 302, 0]) assert.equal(fb.messageFor(s, '{"message":"x"}'), null);
  });
  it('constants match the spec and the server-side text', () => {
    assert.equal(fb.GENERIC_ERROR, GENERIC);
    assert.equal(fb.NETWORK_ERROR, "Can't reach the server. Check your connection and try again.");
    assert.equal(fb.GENERIC_ERROR, GENERIC_ERROR);
  });
});
