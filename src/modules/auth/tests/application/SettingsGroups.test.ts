import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SettingsGroups } from '../../application/settings/SettingsGroups';
import type { SettingsGroup } from '../../application/settings/SettingsGroups';

const group = (key: string, order: number, over: Partial<SettingsGroup> = {}): SettingsGroup =>
  ({ key, title: key, order, view: `m/views/${key}`, data: async () => ({}), ...over });

describe('SettingsGroups', () => {
  it('lists groups by order', () => {
    const g = new SettingsGroups();
    g.register(group('tags', 40));
    g.register(group('account', 10));
    g.register(group('statuses', 30));
    assert.deepEqual(g.all().map((x) => x.key), ['account', 'statuses', 'tags']);
  });

  it('registering the same key replaces the group', () => {
    const g = new SettingsGroups();
    g.register(group('account', 10));
    g.register(group('account', 5, { title: 'New' }));
    assert.equal(g.all().length, 1);
    assert.equal(g.all()[0].title, 'New');
  });
});
