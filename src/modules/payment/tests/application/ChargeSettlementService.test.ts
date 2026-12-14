import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ChargeSettlementService } from '../../application/services/ChargeSettlementService';
import type { ChargeService } from '../../application/services/ChargeService';
import { PurchaseService } from '../../application/services/PurchaseService';
import type { PurchaseStore } from '../../infrastructure/stores/PurchaseStore';
import type { ChargeItemStore } from '../../infrastructure/stores/ChargeItemStore';
import { chargeItem, FakeChargeItemStore, FakePurchaseStore } from '../fixtures/payment';
import type { ChargeEventService } from '../../application/services/ChargeEventService';
import type { Charge } from '../../domain/models/Charge';
import {
  CHARGE_CANCELED,
  CHARGE_FAILED,
  CHARGE_PAID,
  type ChargeFailed,
  type ChargePaid,
} from '../../application/events/ChargeEvents';
import { makeCharge } from '../fixtures/Charge.generated';
import { RecordingEventBus } from '../../../../shared/events/tests/RecordingEventBus';

function build(charge: Charge, options: { failFirstStatusChange?: boolean; failedWinsFirst?: boolean; paidWinsFirst?: boolean } = {}) {
  const bus = new RecordingEventBus();
  const appended: string[] = [];
  const order: string[] = [];
  let failNext = options.failFirstStatusChange === true;
  const items = new FakeChargeItemStore();
  items.items.push(
    chargeItem({ id: 1, chargeId: 3, priceId: 4, productId: 7, amount: '19.99', position: 0 }),
  );
  const purchaseStore = new FakePurchaseStore();
  const insert = purchaseStore.insertIgnore.bind(purchaseStore);
  purchaseStore.insertIgnore = async (row) => { order.push('purchase'); await insert(row); };
  const purchaseService = new PurchaseService(purchaseStore as unknown as PurchaseStore, items as unknown as ChargeItemStore);
  let current = charge;
  const chargeService = {
    findById: async () => current,
    // Compare-and-set like the real service: null for a caller that finds the status already moved.
    transitionStatus: async (_id: number, from: string, status: string) => {
      if (failNext) { failNext = false; throw new Error('db went away'); }
      // Simulates a concurrent notification committing its move just before this caller's.
      const rival = options.failedWinsFirst ? 'failed' : options.paidWinsFirst ? 'paid' : null;
      options.failedWinsFirst = false;
      options.paidWinsFirst = false;
      if (rival && current.status.toString() === from) {
        order.push(`status:${rival}`);
        current = current.withStatus(rival, { paidAt: rival === 'paid' ? new Date() : null });
      }
      if (current.status.toString() !== from) return null;
      order.push(`status:${status}`);
      current = current.withStatus(status, { paidAt: status === 'paid' ? new Date() : null });
      return current;
    },
    itemsOf: (id: number) => items.findByChargeId(id),
  } as unknown as ChargeService;
  const chargeEvents = { append: async (_id: number, type: string) => { appended.push(type); } } as unknown as ChargeEventService;
  bus.on(CHARGE_PAID, () => { order.push('event:paid'); });
  bus.on(CHARGE_FAILED, () => { order.push('event:failed'); });
  bus.on(CHARGE_CANCELED, () => { order.push('event:canceled'); });
  return {
    bus, appended, order, purchaseStore,
    service: new ChargeSettlementService(chargeService, chargeEvents, purchaseService, bus),
  };
}

const pending = () => makeCharge({
  id: 3,
  contextType: 'order',
  contextId: 12,
  metadata: '{"orderId":2}',
  payerId: 8,
  priceId: 4,
  amount: '19.99',
  currencyCode: 'USD',
  ownerId: 6,
  status: 'pending',
});

describe('ChargeSettlementService.settle', () => {
  it('announces a paid charge with the context the asking module gave', async () => {
    const { bus, service } = build(pending());

    await service.settle(3, 'paid', 'cs_1', {});

    const [paid] = bus.ofType<ChargePaid>(CHARGE_PAID);
    assert.deepEqual(paid.payload, {
      chargeId: 3,
      contextType: 'order',
      contextId: 12,
      metadata: { orderId: 2 },
      payerId: 8,
      priceId: 4,
      amount: '19.99',
      currencyCode: 'USD',
      ownerId: 6,
      kind: 'checkout', subscriptionId: null,
      items: [{ priceId: 4, productId: 7, amount: '19.99' }],
    });
  });

  it('records the purchase of the charge\'s product, for its payer and owner, before announcing it paid', async () => {
    const { order, purchaseStore, service } = build(pending());

    await service.settle(3, 'paid', 'cs_1', {});

    assert.deepEqual(order, ['purchase', 'status:paid', 'event:paid']);
    assert.equal(purchaseStore.purchases.length, 1);
    const [purchase] = purchaseStore.purchases;
    assert.deepEqual(
      [purchase.payerId, purchase.productId, purchase.chargeId, purchase.priceId, purchase.ownerId, purchase.purchaseKey],
      [8, 7, 3, 4, 6, '3:7'],
    );
  });

  it('records nothing new when the paid notification is replayed', async () => {
    const first = build(pending());
    await first.service.settle(3, 'paid', 'cs_1', {});

    const replay = build(pending().withStatus('paid'));
    replay.purchaseStore.purchases.push(...first.purchaseStore.purchases);
    await replay.service.settle(3, 'paid', 'cs_1', {});

    assert.equal(replay.purchaseStore.inserts, 0);
    assert.equal(replay.purchaseStore.purchases.length, 1);
    assert.equal(replay.bus.published.length, 0);
  });

  it('leaves the charge pending for Stripe\'s retry when the status change fails, and the retry does not duplicate the purchase', async () => {
    const w = build(pending(), { failFirstStatusChange: true });

    await assert.rejects(() => w.service.settle(3, 'paid', 'cs_1', {}), /db went away/);
    assert.equal(w.bus.ofType(CHARGE_PAID).length, 0);

    await w.service.settle(3, 'paid', 'cs_1', {});

    assert.equal(w.purchaseStore.purchases.length, 1);
    assert.equal(w.bus.ofType(CHARGE_PAID).length, 1);
  });

  it('records no purchase for a failed or a canceled charge', async () => {
    for (const status of ['failed', 'canceled'] as const) {
      const w = build(pending());
      await w.service.settle(3, status, null, {});
      assert.equal(w.purchaseStore.inserts, 0, status);
      assert.equal(w.purchaseStore.purchases.length, 0, status);
    }
  });

  it('records a purchase when a canceled charge is paid after all', async () => {
    const w = build(pending().withStatus('canceled'));
    await w.service.settle(3, 'paid', 'cs_1', {});
    assert.equal(w.purchaseStore.purchases.length, 1);
  });

  it('carries the items on the failed and canceled events too', async () => {
    const failed = build(pending());
    await failed.service.settle(3, 'failed', null, {});
    const [event] = failed.bus.ofType<ChargeFailed>(CHARGE_FAILED);
    assert.deepEqual(event.payload.items, [{ priceId: 4, productId: 7, amount: '19.99' }]);
  });

  it('announces canceled and failed charges as their own events', async () => {
    const canceled = build(pending());
    await canceled.service.settle(3, 'canceled', null, {});
    assert.equal(canceled.bus.ofType(CHARGE_CANCELED).length, 1);

    const failed = build(pending());
    await failed.service.settle(3, 'failed', null, {});
    assert.equal(failed.bus.ofType(CHARGE_FAILED).length, 1);
  });

  it('records the outcome on the charge log as well', async () => {
    const { appended, service } = build(pending());

    await service.settle(3, 'paid', 'cs_1', {});

    assert.deepEqual(appended, ['webhook_received', 'paid']);
  });

  it('announces a paid charge once when the paid notification is replayed simultaneously', async () => {
    const { bus, purchaseStore, service } = build(pending());

    await Promise.all(Array.from({ length: 8 }, () => service.settle(3, 'paid', 'cs_1', {})));

    assert.equal(bus.ofType(CHARGE_PAID).length, 1);
    assert.equal(purchaseStore.purchases.length, 1);
  });

  it('settles a paid notification that loses the race to a failed one, and delivers once', async () => {
    const { bus, order, service } = build(pending(), { failedWinsFirst: true });

    const result = await service.settle(3, 'paid', 'cs_1', {});

    assert.equal(result.status.toString(), 'paid');
    assert.equal(bus.ofType<ChargePaid>(CHARGE_PAID).length, 1);
    assert.deepEqual(order.filter((o) => o.startsWith('status:')), ['status:failed', 'status:paid']);
  });

  it('does not let a failed notification override a paid one that won the race', async () => {
    const { bus, service } = build(pending(), { paidWinsFirst: true });

    const result = await service.settle(3, 'failed', null, {});

    assert.equal(result.status.toString(), 'paid');
    assert.equal(bus.ofType(CHARGE_FAILED).length, 0);
  });

  it('announces nothing when the same outcome is replayed', async () => {
    const { bus, service } = build(pending().withStatus('paid'));

    await service.settle(3, 'paid', 'cs_1', {});

    assert.equal(bus.published.length, 0);
  });

  it('announces nothing when a cancel arrives after the payment', async () => {
    const { bus, service } = build(pending().withStatus('paid'));

    const result = await service.settle(3, 'canceled', null, {});

    assert.equal(result.status.toString(), 'paid');
    assert.equal(bus.published.length, 0);
  });

  it('still settles the charge when a subscriber fails', async () => {
    const { bus, service } = build(pending());
    bus.on(CHARGE_PAID, () => { throw new Error('email provider down'); });

    const result = await service.settle(3, 'paid', 'cs_1', {});

    assert.equal(result.status.toString(), 'paid');
  });
});
