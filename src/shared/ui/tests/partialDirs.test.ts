import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { partialDirs } from '../partialDirs';

describe('partialDirs', () => {
  let src: string;
  before(() => {
    src = mkdtempSync(path.join(tmpdir(), 'partials-'));
    mkdirSync(path.join(src, 'modules', 'b', 'views', 'partials'), { recursive: true });
    mkdirSync(path.join(src, 'modules', 'a', 'views', 'partials'), { recursive: true });
    mkdirSync(path.join(src, 'modules', 'c', 'views'), { recursive: true }); // no partials folder
  });
  after(() => rmSync(src, { recursive: true, force: true }));

  it('lists the kit components folder first, then each module that has a partials folder', () => {
    assert.deepEqual(partialDirs(src), [
      path.join(src, 'shared', 'ui', 'views', 'components'),
      path.join(src, 'modules', 'a', 'views', 'partials'),
      path.join(src, 'modules', 'b', 'views', 'partials'),
    ]);
  });

  it('survives a source folder with no modules', () => {
    const empty = mkdtempSync(path.join(tmpdir(), 'partials-empty-'));
    try {
      assert.deepEqual(partialDirs(empty), [path.join(empty, 'shared', 'ui', 'views', 'components')]);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });
});
