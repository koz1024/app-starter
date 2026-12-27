import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { JobQueue } from '../JobQueue';
import { JobRegistry } from '../JobRegistry';
import { FakeJobStore } from './FakeJobStore';

function setup() {
  const registry = new JobRegistry();
  registry.register('mail.send', async () => {});
  const store = new FakeJobStore();
  return { store, queue: new JobQueue(registry, store) };
}

describe('JobQueue.enqueue', () => {
  it('returns the id and stores the payload as JSON', async () => {
    const { store, queue } = setup();
    const id = await queue.enqueue({ type: 'mail.send', payload: { userId: 7 } });
    assert.equal(id, 1);
    assert.equal(store.inserted[0].payload, '{"userId":7}');
  });

  it('returns null while a job with the same key is waiting, and adds nothing', async () => {
    const { store, queue } = setup();
    await queue.enqueue({ type: 'mail.send', payload: { a: 1 }, uniqueKey: 'mail:1' });
    const second = await queue.enqueue({ type: 'mail.send', payload: { a: 2 }, uniqueKey: 'mail:1' });
    assert.equal(second, null);
    assert.equal(store.inserted.length, 1);
    assert.equal(store.inserted[0].payload, '{"a":1}');
  });

  it('puts the key in both uniqueKey and waitingKey; no key leaves both null', async () => {
    const { store, queue } = setup();
    await queue.enqueue({ type: 'mail.send', payload: {}, uniqueKey: 'k.1' });
    await queue.enqueue({ type: 'mail.send', payload: {} });
    assert.deepEqual([store.inserted[0].uniqueKey, store.inserted[0].waitingKey], ['k.1', 'k.1']);
    assert.deepEqual([store.inserted[1].uniqueKey, store.inserted[1].waitingKey], [null, null]);
  });

  it('runAt defaults to now and is also the planned time', async () => {
    const { store, queue } = setup();
    const before = Date.now();
    await queue.enqueue({ type: 'mail.send', payload: {} });
    const row = store.inserted[0];
    assert.ok((row.runAt as Date).getTime() >= before);
    assert.equal(row.plannedAt, row.runAt);
    const at = new Date('2030-01-01T00:00:00Z');
    await queue.enqueue({ type: 'mail.send', payload: {}, runAt: at });
    assert.equal(store.inserted[1].runAt, at);
    assert.equal(store.inserted[1].plannedAt, at);
  });

  it('rejects an unknown type', async () => {
    const { queue } = setup();
    await assert.rejects(queue.enqueue({ type: 'nope', payload: {} }), /Unknown job type "nope"/);
  });

  it('rejects a bad unique key (upper case, empty, too long)', async () => {
    const { queue } = setup();
    for (const key of ['Mail', '', 'a'.repeat(256), 'é']) {
      await assert.rejects(queue.enqueue({ type: 'mail.send', payload: {}, uniqueKey: key }), /Invalid unique key/);
    }
  });

  it('reserves keys that start with "schedule:"', async () => {
    const { queue } = setup();
    await assert.rejects(
      queue.enqueue({ type: 'mail.send', payload: {}, uniqueKey: 'schedule:x' }),
      /Unique keys starting with "schedule:" are reserved/,
    );
  });
});

describe('JobRegistry', () => {
  it('rejects a duplicate type, a bad type and a bad maxAttempts', () => {
    const r = new JobRegistry();
    r.register('a.b', async () => {});
    assert.throws(() => r.register('a.b', async () => {}), /Job type "a.b" is already registered/);
    assert.throws(() => r.register('A', async () => {}), /Invalid job type "A"/);
    assert.throws(() => r.register('x', async () => {}, { maxAttempts: 0 }), /maxAttempts must be a whole number above 0/);
  });

  it('maxAttemptsOf is 8 unless the type sets its own', () => {
    const r = new JobRegistry();
    r.register('a', async () => {});
    r.register('b', async () => {}, { maxAttempts: 2 });
    assert.deepEqual([r.maxAttemptsOf('a'), r.maxAttemptsOf('b'), r.maxAttemptsOf('zzz')], [8, 2, 8]);
  });
});
