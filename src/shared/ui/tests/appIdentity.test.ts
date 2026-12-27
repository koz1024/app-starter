import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { appName, appTagline } from '../appIdentity';

const saved = { name: process.env.APP_NAME, tagline: process.env.APP_TAGLINE };

function restore(key: 'APP_NAME' | 'APP_TAGLINE', value: string | undefined) {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

describe('appIdentity', () => {
  afterEach(() => {
    restore('APP_NAME', saved.name);
    restore('APP_TAGLINE', saved.tagline);
  });

  it('uses the configured name and line', () => {
    process.env.APP_NAME = ' Todos.One ';
    process.env.APP_TAGLINE = 'Your external brain';
    assert.equal(appName(), 'Todos.One');
    assert.equal(appTagline(), 'Your external brain');
  });

  it('falls back to "App" and no line when unset', () => {
    delete process.env.APP_NAME;
    delete process.env.APP_TAGLINE;
    assert.equal(appName(), 'App');
    assert.equal(appTagline(), null);
  });

  it('treats blank variables as unset', () => {
    process.env.APP_NAME = '   ';
    process.env.APP_TAGLINE = '  ';
    assert.equal(appName(), 'App');
    assert.equal(appTagline(), null);
  });
});
