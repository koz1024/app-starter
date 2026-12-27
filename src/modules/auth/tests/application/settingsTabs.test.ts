import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const sandbox: { settingsTabs?: { pick(hash: string, keys: string[]): string | null } } = {};
vm.runInNewContext(readFileSync(join(process.cwd(), 'web/js/settings-tabs.js'), 'utf8'), { window: sandbox });
const pick = sandbox.settingsTabs!.pick;

describe('settings-tabs.js pick', () => {
  it('opens the tab the address names, else the first; none without tabs', () => {
    assert.equal(pick('#tags', ['account', 'tags']), 'tags');
    assert.equal(pick('', ['account', 'tags']), 'account');
    assert.equal(pick('#nope', ['account', 'tags']), 'account');
    assert.equal(pick('#tags', []), null);
  });
});
