import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sendSaved, triggerEvents } from '../hxResponses';

function fakeRes() {
  const headers: Record<string, string> = {};
  const res: any = {
    statusCode: 0,
    body: undefined as unknown,
    setHeader(k: string, v: string) {
      // Node refuses non-ASCII header values
      if (/[^\x20-\x7e]/.test(v)) throw new TypeError('Invalid character in header content');
      headers[k] = v;
    },
    status(c: number) { res.statusCode = c; return res; },
    send(b: unknown) { res.body = b; return res; },
  };
  return { res, headers };
}

describe('hxResponses', () => {
  it('sendSaved answers 200, empty body, HX-Location to #main', () => {
    const { res, headers } = fakeRes();
    sendSaved(res, { path: '/providers/3' });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body, '');
    assert.deepEqual(JSON.parse(headers['HX-Location']), { path: '/providers/3', target: '#main', swap: 'innerHTML' });
    assert.equal(headers['HX-Trigger'], undefined);
  });

  it('sendSaved carries the message and several events in HX-Trigger', () => {
    const { res, headers } = fakeRes();
    sendSaved(res, { path: '/x', message: 'Provider saved.', events: ['provider-changed', 'todo-changed'] });
    assert.deepEqual(JSON.parse(headers['HX-Trigger']), {
      'app:saved': { message: 'Provider saved.' },
      'provider-changed': {},
      'todo-changed': {},
    });
  });

  it('sendSaved with events and no message sends no app:saved', () => {
    const { res, headers } = fakeRes();
    sendSaved(res, { path: '/x', events: ['a-changed'] });
    assert.deepEqual(JSON.parse(headers['HX-Trigger']), { 'a-changed': {} });
  });

  it('escapes non-ASCII text and paths so the header is valid', () => {
    const { res, headers } = fakeRes();
    sendSaved(res, { path: '/тест/é', message: 'Сохранено ✓' });
    assert.ok(!/[^\x20-\x7e]/.test(headers['HX-Location']));
    assert.ok(!/[^\x20-\x7e]/.test(headers['HX-Trigger']));
    assert.equal(JSON.parse(headers['HX-Location']).path, '/тест/é');
    assert.equal(JSON.parse(headers['HX-Trigger'])['app:saved'].message, 'Сохранено ✓');
  });

  it('an event with a detail carries it, next to plain ones, in both', () => {
    const saved = { id: 7, path: '4.7', parentIds: [4] };
    const a = fakeRes();
    sendSaved(a.res, { path: '/x', events: [{ name: 'list-changed', detail: { saved } }, 'todo-changed'] });
    assert.deepEqual(JSON.parse(a.headers['HX-Trigger']), { 'list-changed': { saved }, 'todo-changed': {} });
    const b = fakeRes();
    triggerEvents(b.res, [{ name: 'list-changed', detail: { name: 'Дом' } }]);
    assert.ok(!/[^\x20-\x7e]/.test(b.headers['HX-Trigger']));
    assert.deepEqual(JSON.parse(b.headers['HX-Trigger']), { 'list-changed': { name: 'Дом' } });
  });

  it('triggerEvents sets HX-Trigger only, and nothing for no events', () => {
    const a = fakeRes();
    triggerEvents(a.res, ['todo-changed', 'tag-changed']);
    assert.deepEqual(JSON.parse(a.headers['HX-Trigger']), { 'todo-changed': {}, 'tag-changed': {} });
    assert.equal(a.headers['HX-Location'], undefined);
    const b = fakeRes();
    triggerEvents(b.res, []);
    assert.equal(b.headers['HX-Trigger'], undefined);
  });

  it('triggerEvents with a notice adds app:notice, escaped, even with no events', () => {
    const a = fakeRes();
    triggerEvents(a.res, ['list-changed'], 'Still in Дом, Travel');
    assert.deepEqual(JSON.parse(a.headers['HX-Trigger']), { 'list-changed': {}, 'app:notice': { message: 'Still in Дом, Travel' } });
    const b = fakeRes();
    triggerEvents(b.res, [], 'Moved');
    assert.deepEqual(JSON.parse(b.headers['HX-Trigger']), { 'app:notice': { message: 'Moved' } });
    const c = fakeRes();
    triggerEvents(c.res, ['x-changed'], '');
    assert.deepEqual(JSON.parse(c.headers['HX-Trigger']), { 'x-changed': {} });
  });
});
