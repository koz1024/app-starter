import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loginRedirectPath, pathOfUrl, safeReturnTo } from '../returnTo';

describe('safeReturnTo', () => {
  it('accepts same-origin paths', () => {
    assert.equal(safeReturnTo('/pages/3'), '/pages/3');
    assert.equal(safeReturnTo('/pages?page=2'), '/pages?page=2');
  });
  it('rejects everything else', () => {
    for (const bad of [
      undefined, '', ['/a'], 'https://evil.example/x', '//evil.example', '/\\evil.example',
      '/a\\b', '/a\r\nSet-Cookie: x', 'javascript:alert(1)', 'pages', '/' + 'a'.repeat(2048),
    ]) {
      assert.equal(safeReturnTo(bad), null, JSON.stringify(bad));
    }
  });
});

describe('loginRedirectPath', () => {
  it('has no returnTo when none is given', () => {
    assert.equal(loginRedirectPath(null), '/login?reason=expired');
  });
  it('encodes the returnTo', () => {
    assert.equal(loginRedirectPath('/pages/3?tab=x'), '/login?reason=expired&returnTo=%2Fpages%2F3%3Ftab%3Dx');
  });
});

describe('pathOfUrl', () => {
  it('returns path and query, or null', () => {
    assert.equal(pathOfUrl('http://h:3999/pages/3?x=1'), '/pages/3?x=1');
    assert.equal(pathOfUrl('nope'), null);
    assert.equal(pathOfUrl(undefined), null);
  });
});
