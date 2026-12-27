import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const modulesDir = join(root, 'src/modules');
const views: { file: string; text: string }[] = [];
for (const mod of readdirSync(modulesDir)) {
  const dir = join(modulesDir, mod, 'views');
  let files: string[] = [];
  try { files = readdirSync(dir).filter((f) => f.endsWith('.hbs')); } catch { continue; }
  for (const f of files) views.push({ file: `${mod}/views/${f}`, text: readFileSync(join(dir, f), 'utf8') });
}
const detailTemplate = readFileSync(join(root, 'docs/system/standard-module/modules/bookmark/views/bookmarkDetail.hbs'), 'utf8');

describe('delete buttons navigate only on success', () => {
  it('no view navigates unconditionally after a request', () => {
    const bad = views.filter((v) => v.text.includes('hx-on::after-request="window.location')).map((v) => v.file);
    assert.deepEqual(bad, []);
  });
  it('the standard module uses navigateOnSuccess', () => {
    assert.ok(!detailTemplate.includes('hx-on::after-request="window.location'));
    assert.ok(detailTemplate.includes(`hx-on::after-request="navigateOnSuccess(event, '/bookmarks')"`));
  });
  it('the cms page detail goes back to the list only on success', () => {
    const v = views.find((x) => x.file === 'cms/views/pageDetail.hbs');
    if (!v) return; // the app removed cms
    assert.ok(v.text.includes(`hx-on::after-request="navigateOnSuccess(event, '/pages')"`));
  });
});
