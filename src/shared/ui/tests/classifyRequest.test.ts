import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyRequest } from '../errors/classifyRequest';

const html = 'text/html,application/xhtml+xml,*/*;q=0.8';

describe('classifyRequest', () => {
  it('/api routes are api whatever the headers', () => {
    assert.equal(classifyRequest({ path: '/api/pages', headers: { accept: html } }), 'api');
    assert.equal(classifyRequest({ path: '/api/pages', headers: { 'hx-request': 'true' } }), 'api');
    assert.equal(classifyRequest({ path: '/api', headers: {} }), 'api');
    assert.equal(classifyRequest({ path: '/api/webhooks/stripe', headers: {} }), 'api');
  });
  it('hx-request is htmx', () => {
    assert.equal(classifyRequest({ path: '/pages', headers: { 'hx-request': 'true', accept: '*/*' } }), 'htmx');
  });
  it('Accept with text/html is a page', () => {
    assert.equal(classifyRequest({ path: '/pages', headers: { accept: html } }), 'page');
    assert.equal(classifyRequest({ path: '/apis', headers: { accept: html } }), 'page');
  });
  it('anything else is data', () => {
    assert.equal(classifyRequest({ path: '/pages', headers: { accept: '*/*' } }), 'data');
    assert.equal(classifyRequest({ path: '/pages', headers: {} }), 'data');
  });
});
