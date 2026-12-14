import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EventBus, domainEvent } from '../EventBus';

describe('EventBus', () => {
  it('delivers an event to every handler registered for its type', async () => {
    const bus = new EventBus();
    const seen: string[] = [];
    bus.on('a', () => { seen.push('first'); });
    bus.on('a', async () => { seen.push('second'); });
    bus.on('b', () => { seen.push('other'); });

    await bus.publish(domainEvent('a', { id: 1 }));

    assert.deepEqual(seen, ['first', 'second']);
  });

  it('passes the payload and a timestamp through', async () => {
    const bus = new EventBus();
    let received: { payload: unknown; occurredAt: Date } | null = null;
    bus.on('a', (event) => { received = event; });

    await bus.publish(domainEvent('a', { id: 7 }));

    assert.deepEqual(received!.payload, { id: 7 });
    assert.ok(received!.occurredAt instanceof Date);
  });

  it('does not throw to the publisher when a handler fails, and still runs the rest', async () => {
    const bus = new EventBus();
    let ran = false;
    bus.on('a', () => { throw new Error('boom'); });
    bus.on('a', () => { ran = true; });

    await assert.doesNotReject(bus.publish(domainEvent('a', {})));
    assert.equal(ran, true);
  });

  it('is a no-op for an event nobody listens to', async () => {
    await assert.doesNotReject(new EventBus().publish(domainEvent('nobody', {})));
  });
});
