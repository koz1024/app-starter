import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { ChargeService } from '../../application/services/ChargeService';
import { ChargeEventService } from '../../application/services/ChargeEventService';
import { FakeChargeStore, FakeChargeItemStore, FIXTURE_OWNER_ID } from '../fixtures/payment';
import { FakeChargeEventStore } from '../fixtures/ChargeEvent.generated';
import type { ChargeStore } from '../../infrastructure/stores/ChargeStore';
import type { ChargeItemStore } from '../../infrastructure/stores/ChargeItemStore';
import type { ChargeEventStore } from '../../infrastructure/stores/ChargeEventStore';

const ITEMS = [{ priceId: 4, productId: 7, amount: '9.99', position: 0 }];

describe('ChargeService + ChargeEventService', () => {
  let charges: FakeChargeStore;
  let events: FakeChargeEventStore;
  let chargeService: ChargeService;
  let eventService: ChargeEventService;

  beforeEach(() => {
    charges = new FakeChargeStore();
    events = new FakeChargeEventStore();
    chargeService = new ChargeService(charges as unknown as ChargeStore, new FakeChargeItemStore() as unknown as ChargeItemStore);
    eventService = new ChargeEventService(events as unknown as ChargeEventStore);
  });

  it('records a pending charge and a created event', async () => {
    const charge = await chargeService.record({
      contextType: 'order',
      contextId: 2,
      payerId: 3,
      priceId: 4,
      providerId: 5,
      amount: '9.99',
      currencyCode: 'USD',
      ownerId: FIXTURE_OWNER_ID,
    }, ITEMS);
    await eventService.append(charge.id, 'created', { amount: '9.99' });
    assert.equal(charge.status.toString(), 'pending');
    assert.equal((await eventService.listByChargeId(charge.id)).length, 1);
  });

  it('stores the items with the charge', async () => {
    const charge = await chargeService.record({
      contextType: 'order', contextId: 2, payerId: 3, priceId: 4, providerId: 5,
      amount: '9.99', currencyCode: 'USD', ownerId: FIXTURE_OWNER_ID,
    }, ITEMS);
    assert.deepEqual(charges.items.map((i) => [i.chargeId, i.productId, i.priceId, i.position]), [[charge.id, 7, 4, 0]]);
  });

  it('is idempotent on paid status and still logs webhook_received', async () => {
    const charge = await chargeService.record({
      contextType: 'order',
      contextId: 2,
      payerId: 3,
      priceId: 4,
      providerId: 5,
      amount: '9.99',
      currencyCode: 'USD',
      ownerId: FIXTURE_OWNER_ID,
    }, ITEMS);
    await chargeService.applyStatus(charge.id, 'paid', { paidAt: new Date(), providerReference: 'cs_1' });
    await eventService.append(charge.id, 'webhook_received', { id: 'evt_1' });
    const again = await chargeService.applyStatus(charge.id, 'paid', { providerReference: 'cs_1' });
    await eventService.append(again.id, 'webhook_received', { id: 'evt_2' });
    assert.equal(again.status.toString(), 'paid');
    const log = await eventService.listByChargeId(charge.id);
    assert.equal(log.filter((e) => e.type.toString() === 'webhook_received').length, 2);
  });

  it('moves the status only for the first caller that still sees the expected one', async () => {
    const charge = await chargeService.record({
      contextType: 'order', contextId: 2, payerId: 3, priceId: 4, providerId: 5,
      amount: '9.99', currencyCode: 'USD', ownerId: FIXTURE_OWNER_ID,
    }, ITEMS);

    const first = await chargeService.transitionStatus(charge.id, 'pending', 'paid', { paidAt: new Date() });
    const second = await chargeService.transitionStatus(charge.id, 'pending', 'paid', { paidAt: new Date() });

    assert.equal(first?.status.toString(), 'paid');
    assert.equal(second, null);
  });
});
