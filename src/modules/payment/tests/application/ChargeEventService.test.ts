import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { ChargeEventService } from '../../application/services/ChargeEventService';
import { FakeChargeEventStore } from '../fixtures/ChargeEvent.generated';
import type { ChargeEventStore } from '../../infrastructure/stores/ChargeEventStore';

describe('ChargeEventService', () => {
  let store: FakeChargeEventStore;
  let service: ChargeEventService;

  beforeEach(() => {
    store = new FakeChargeEventStore();
    service = new ChargeEventService(store as unknown as ChargeEventStore);
  });

  it('appends events and lists them by charge', async () => {
    await service.append(1, 'created', {});
    await service.append(1, 'checkout_started', { kind: 'redirect' });
    await service.append(2, 'created', {});
    const forOne = await service.listByChargeId(1);
    assert.equal(forOne.length, 2);
    assert.equal(forOne[1].type.toString(), 'checkout_started');
  });
});
