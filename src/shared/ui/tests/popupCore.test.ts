import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const source = readFileSync(join(process.cwd(), 'web/js/popup-core.js'), 'utf8');
const sandbox: { popupCore?: any } = {};
vm.runInNewContext(source, { window: sandbox, URL });
const core = sandbox.popupCore;
// values built inside the vm have another realm's prototypes
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));
const BASE = 'http://localhost:3000/providers';

describe('popup-core.js clicks and addresses', () => {
  it('a plain left click opens the popup', () => {
    assert.equal(core.isPlainClick({ button: 0 }), true);
  });
  it('ctrl, cmd, shift, alt, middle click and a handled click do not', () => {
    for (const evt of [{ button: 0, ctrlKey: true }, { button: 0, metaKey: true }, { button: 0, shiftKey: true },
      { button: 0, altKey: true }, { button: 1 }, { button: 0, defaultPrevented: true }]) {
      assert.equal(core.isPlainClick(evt), false);
    }
  });
  it('pathOf keeps path, query and hash of the same origin', () => {
    assert.equal(core.pathOf('/providers/new?x=1#a', BASE), '/providers/new?x=1#a');
    assert.equal(core.pathOf('http://localhost:3000/a/b', BASE), '/a/b');
    assert.equal(core.pathOf('new', BASE), '/new');
  });
  it('pathOf is null for another origin', () => {
    assert.equal(core.pathOf('https://evil.example/x', BASE), null);
    assert.equal(core.pathOf('//evil.example/x', BASE), null);
  });
});

describe('popup-core.js serialize', () => {
  it('equal values are equal, a changed value differs, a reverted value is equal again', () => {
    const a = core.serialize([['title', 'A'], ['n', '1']]);
    assert.notEqual(core.serialize([['title', 'AB'], ['n', '1']]), a);
    assert.equal(core.serialize([['title', 'A'], ['n', '1']]), a);
  });
  it('an empty form and a form with an emptied field differ', () => {
    assert.notEqual(core.serialize([['t', '']]), core.serialize([['t', 'x']]));
  });
  it('files count by name and size', () => {
    const f = (name: string, size: number) => ({ name, size });
    assert.equal(core.serialize([['f', f('a.png', 3)]]), core.serialize([['f', f('a.png', 3)]]));
    assert.notEqual(core.serialize([['f', f('a.png', 3)]]), core.serialize([['f', f('b.png', 3)]]));
    assert.notEqual(core.serialize([['f', f('a.png', 3)]]), core.serialize([['f', f('a.png', 4)]]));
  });
});

describe('popup-core.js headers', () => {
  it('readTriggers reads a JSON object with details', () => {
    assert.deepEqual(plain(core.readTriggers('{"app:saved":{"message":"Hi"},"todo-changed":{}}')),
      [{ name: 'app:saved', detail: { message: 'Hi' } }, { name: 'todo-changed', detail: {} }]);
  });
  it('readTriggers reads a comma list, and null or bad JSON give nothing', () => {
    assert.deepEqual(plain(core.readTriggers('a-changed, b-changed')), [{ name: 'a-changed', detail: {} }, { name: 'b-changed', detail: {} }]);
    assert.deepEqual(plain(core.readTriggers(null)), []);
    assert.deepEqual(plain(core.readTriggers('')), []);
    assert.deepEqual(plain(core.readTriggers('{oops')), []);
  });
  it('readLocation reads a plain path or JSON { path }', () => {
    assert.equal(core.readLocation('/x/1'), '/x/1');
    assert.equal(core.readLocation('{"path":"/x/2","target":"#main"}'), '/x/2');
    assert.equal(core.readLocation(null), null);
    assert.equal(core.readLocation('{"target":"#main"}'), null);
  });
  it('defaultMessage is "Deleted." for DELETE, else "Saved."', () => {
    assert.equal(core.defaultMessage('DELETE'), 'Deleted.');
    assert.equal(core.defaultMessage('delete'), 'Deleted.');
    for (const v of ['POST', 'PUT', 'PATCH']) assert.equal(core.defaultMessage(v), 'Saved.');
  });
});

describe('popup-core.js stack', () => {
  it('opening nested content adds a level and back returns the previous path', () => {
    const s = core.createStack();
    s.open('/a');
    s.open('/b');
    assert.equal(s.depth(), 2);
    assert.equal(s.current(), '/b');
    assert.equal(s.back(), '/a');
    assert.equal(s.depth(), 1);
  });
  it('back at the first level returns null and keeps it', () => {
    const s = core.createStack();
    s.open('/a');
    assert.equal(s.back(), null);
    assert.equal(s.current(), '/a');
  });
  it('opening the current path again adds no level', () => {
    const s = core.createStack();
    s.open('/a');
    s.open('/a');
    assert.equal(s.depth(), 1);
  });
  it('replace swaps the current level; clear empties', () => {
    const s = core.createStack();
    s.open('/a');
    s.open('/b');
    s.replace('/c');
    assert.equal(s.depth(), 2);
    assert.equal(s.current(), '/c');
    s.clear();
    assert.equal(s.depth(), 0);
    assert.equal(s.current(), null);
  });
});
