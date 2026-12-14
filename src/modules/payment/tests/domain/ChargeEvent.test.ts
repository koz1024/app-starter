import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ChargeEventStore } from '../../infrastructure/stores/ChargeEventStore';
import { FakeChargeEventStore } from '../fixtures/ChargeEvent.generated';

describe('ChargeEventStore', () => {
  it('exposes insert and listByChargeId only (append-only)', () => {
    const store = new FakeChargeEventStore();
    assert.equal(typeof store.insert, 'function');
    assert.equal(typeof store.listByChargeId, 'function');
    assert.equal('update' in store, false);
    assert.equal('softDelete' in store, false);
    assert.equal((ChargeEventStore.prototype as { update?: unknown }).update, undefined);
    assert.equal((ChargeEventStore.prototype as { softDelete?: unknown }).softDelete, undefined);
  });
});
