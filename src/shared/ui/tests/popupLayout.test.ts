import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const layout = readFileSync(join(root, 'src/shared/ui/views/layouts/main.hbs'), 'utf8');
const popup = readFileSync(join(root, 'src/shared/ui/views/components/popup.hbs'), 'utf8');

describe('popup layout', () => {
  it('{{> popup}} comes before #main, so its ids win over the page behind', () => {
    const at = layout.indexOf('{{> popup}}');
    assert.ok(at > layout.indexOf('<body'));
    assert.ok(at >= 0 && at < layout.indexOf('id="main"'));
  });

  it('loads the scripts in the order popup-core, popup, confirm-dialog, app, all deferred', () => {
    const names = ['error-feedback', 'popup-core', 'popup', 'confirm-dialog', 'app'];
    const at = names.map((n) => layout.indexOf(`/static/js/${n}.js" defer`));
    assert.ok(at.every((i) => i >= 0), `missing or not deferred: ${at}`);
    assert.deepEqual([...at].sort((a, b) => a - b), at);
  });

  it('the popup is a labelled dialog with close, back and "Open as page"', () => {
    assert.match(popup, /<dialog id="popup"[^>]*aria-labelledby="popup-title"/);
    for (const id of ['popup-back', 'popup-close', 'popup-page', 'popup-body']) assert.ok(popup.includes(`id="${id}"`), id);
    assert.ok(popup.includes('Open as page'));
  });

  it('the confirmation dialog has Cancel and OK, and is an alertdialog', () => {
    assert.match(popup, /<dialog id="confirm-dialog"[^>]*role="alertdialog"/);
    assert.ok(popup.includes('data-confirm="no"') && popup.includes('data-confirm="yes"'));
  });
});
