import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { JobRegistry } from '../JobRegistry';
import { JobScheduler } from '../JobScheduler';
import { FakeJobScheduleStore } from './FakeJobScheduleStore';

function setup() {
  const registry = new JobRegistry();
  registry.register('reminder', async () => {});
  const store = new FakeJobScheduleStore();
  return { store, scheduler: new JobScheduler(registry, store) };
}

const daily = { kind: 'daily', at: '09:00', timezone: 'Europe/Prague' } as const;

describe('JobScheduler.set', () => {
  it('saves a valid schedule', async () => {
    const { store, scheduler } = setup();
    await scheduler.set({ key: 'user.1:reminder', type: 'reminder', payload: { userId: 1 }, recurrence: daily });
    assert.equal(store.saved.get('user.1:reminder')?.input.type, 'reminder');
  });

  it('rejects an unknown type', async () => {
    const { store, scheduler } = setup();
    await assert.rejects(
      scheduler.set({ key: 'k', type: 'nope', payload: {}, recurrence: daily }),
      /Unknown job type "nope"/,
    );
    assert.equal(store.saved.size, 0);
  });

  it('rejects a bad key', async () => {
    const { scheduler } = setup();
    for (const key of ['', 'Upper', 'a'.repeat(201)]) {
      await assert.rejects(
        scheduler.set({ key, type: 'reminder', payload: {}, recurrence: daily }),
        /Invalid schedule key/,
      );
    }
  });

  it('rejects a bad recurrence', async () => {
    const { store, scheduler } = setup();
    await assert.rejects(
      scheduler.set({ key: 'k', type: 'reminder', payload: {}, recurrence: { kind: 'interval', minutes: 0 } }),
      /Interval must be a whole number of minutes above 0/,
    );
    await assert.rejects(
      scheduler.set({ key: 'k', type: 'reminder', payload: {}, recurrence: { kind: 'daily', at: '9', timezone: 'UTC' } }),
      /Local time must be HH:MM, got "9"/,
    );
    await assert.rejects(
      scheduler.set({ key: 'k', type: 'reminder', payload: {}, recurrence: { kind: 'daily', at: '09:00', timezone: 'Mars/Base' } }),
      /Unknown timezone "Mars\/Base"/,
    );
    assert.equal(store.saved.size, 0);
  });
});

describe('JobScheduler.remove', () => {
  it('removes a schedule and says whether it existed', async () => {
    const { scheduler } = setup();
    await scheduler.set({ key: 'k', type: 'reminder', payload: {}, recurrence: daily });
    assert.equal(await scheduler.remove('k'), true);
    assert.equal(await scheduler.remove('k'), false);
  });
});
