import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RefundService } from '../../application/services/RefundService';
import { PurchaseService } from '../../application/services/PurchaseService';
import { ChargeService } from '../../application/services/ChargeService';
import { PurchaseQuery } from '../../application/queries/PurchaseQuery';
import type { ChargeStore } from '../../infrastructure/stores/ChargeStore';
import type { ChargeItemStore } from '../../infrastructure/stores/ChargeItemStore';
import type { ChargeRefundStore } from '../../infrastructure/stores/ChargeRefundStore';
import type { PurchaseStore } from '../../infrastructure/stores/PurchaseStore';
import type { ProductStore } from '../../infrastructure/stores/ProductStore';
import type { PriceStore } from '../../infrastructure/stores/PriceStore';
import type { RefundRequest } from '../../application/gateways/PaymentGateway';
import { CHARGE_REFUNDED, type ChargeRefunded } from '../../application/events/ChargeEvents';
import { Purchase } from '../../domain/models/Purchase';
import { makeCharge } from '../fixtures/Charge.generated';
import {
  chargeItem, FakeChargeItemStore, FakeChargeRefundStore, FakeChargeStore, FakePriceStore, FakeProductStore, FakePurchaseStore, product,
} from '../fixtures/payment';
import { RecordingEventBus } from '../../../../shared/events/tests/RecordingEventBus';
import { testCredentials } from '../fixtures/credentials';

interface Options {
  charge?: Parameters<typeof makeCharge>[0];
  /** Items as [id, productId, amount]. */
  items?: [number, number, string][];
  refuse?: string;
  sessionIntent?: string | null;
}

function build(options: Options = {}) {
  const bus = new RecordingEventBus();
  const charges = new FakeChargeStore();
  charges.charges.push(makeCharge({
    id: 1, payerId: 8, amount: '30.00', status: 'paid', paidAt: new Date(), paymentReference: 'pi_1', ownerId: 6, ...options.charge,
  }));
  const items = new FakeChargeItemStore();
  for (const [id, productId, amount] of options.items ?? [[1, 7, '20.00'], [2, 9, '10.00']]) {
    items.items.push(chargeItem({ id, chargeId: 1, productId, priceId: id, amount, position: id - 1 }));
  }
  const refunds = new FakeChargeRefundStore();
  const purchases = new FakePurchaseStore();
  for (const [id, productId] of (options.items ?? [[1, 7], [2, 9]])) {
    void id;
    purchases.purchases.push(new Purchase({
      id: purchases.purchases.length + 1, payerId: 8, productId, chargeId: 1, priceId: 1,
      purchaseKey: Purchase.keyFor(1, productId), subscriptionId: null, ownerId: 6, createdAt: new Date(), updatedAt: new Date(),
    }));
  }
  const logged: { type: string; payload: unknown }[] = [];
  const chargeEvents = { append: async (_id: number, type: string, payload: unknown) => { logged.push({ type, payload }); } };
  const chargeService = new ChargeService(charges as unknown as ChargeStore, items as unknown as ChargeItemStore);
  const calls: RefundRequest[] = [];
  const lookups: string[] = [];
  const service = new RefundService(
    chargeService,
    chargeEvents as never,
    { findById: async () => ({ config: { toJSON: () => ({ secretKey: 'sk' }) } }) } as never,
    new PurchaseService(purchases as unknown as PurchaseStore, items as unknown as ChargeItemStore),
    items as unknown as ChargeItemStore,
    refunds as unknown as ChargeRefundStore,
    bus, testCredentials(),
  );
  (service as unknown as { stripe: unknown }).stripe = {
    refund: async (_config: unknown, request: RefundRequest) => {
      calls.push(request);
      if (options.refuse) throw new Error(options.refuse);
      return { reference: 're_1' };
    },
    paymentIntentOfCheckout: async (_config: unknown, ref: string) => {
      lookups.push(ref);
      return options.sessionIntent === undefined ? 'pi_from_session' : options.sessionIntent;
    },
  };
  return { bus, charges, items, refunds, purchases, logged, service, calls, lookups, chargeService };
}

const rejects = (promise: Promise<unknown>, status: number, message: string) =>
  assert.rejects(promise, (e: { status?: number; message: string }) => e.status === status && e.message === message);

describe('RefundService.refundItems', () => {
  it('refunds one item with one Stripe call, revokes its purchase and marks the charge partial', async () => {
    const w = build();

    const saved = await w.service.refundItems(1, [2], 6);

    assert.deepEqual(w.calls, [{ paymentIntentReference: 'pi_1', amountCents: 1000, idempotencyKey: 'refund-1-2' }]);
    assert.equal(saved.refundState, 'partial');
    assert.equal(w.items.items[1].refundedAt !== null, true);
    assert.equal(w.items.items[0].refundedAt, null);
    assert.deepEqual(w.purchases.purchases.map((p) => p.productId), [7]);
    assert.equal(w.refunds.refunds[0].status, 'succeeded');
    assert.equal(w.refunds.refunds[0].providerReference, 're_1');
    assert.equal(w.refunds.refunds[0].source, 'panel');
  });

  it('refunds all remaining items in one Stripe call with a sorted-ids idempotency key, one row per item', async () => {
    const w = build();

    const saved = await w.service.refundItems(1, 'all', 6);

    assert.equal(w.calls.length, 1);
    assert.equal(w.calls[0].amountCents, 3000);
    assert.equal(w.calls[0].idempotencyKey, 'refund-1-1-2');
    assert.equal(w.refunds.refunds.length, 2);
    assert.equal(saved.refundState, 'full');
    assert.equal(w.purchases.purchases.length, 0);
  });

  it('skips the already refunded and zero-amount items for "all"', async () => {
    const w = build({ charge: { amount: '20.00' }, items: [[1, 7, '20.00'], [2, 9, '0.00']] });

    await w.service.refundItems(1, 'all');

    assert.equal(w.calls[0].amountCents, 2000);
    assert.equal(w.refunds.refunds.length, 1);
  });

  it('appends a refunded event and publishes payment.charge.refunded with the refunded lines', async () => {
    const w = build();

    await w.service.refundItems(1, [1]);

    assert.deepEqual(w.logged.map((e) => e.type), ['refunded']);
    assert.deepEqual(w.logged[0].payload, { amount: '20.00', itemIds: [1], source: 'panel' });
    const [event] = w.bus.ofType<ChargeRefunded>(CHARGE_REFUNDED);
    assert.equal(event.payload.source, 'panel');
    assert.equal(event.payload.full, false);
    assert.equal(event.payload.refundAmount, '20.00');
    assert.equal(event.payload.refundedTotal, '20.00');
    assert.deepEqual(event.payload.refundedItems, [{ priceId: 1, productId: 7, amount: '20.00' }]);
    assert.equal(event.payload.items.length, 2);
    assert.equal(event.payload.refundId, w.refunds.refunds[0].id);
  });

  it('refunding the last item after another makes the charge full', async () => {
    const w = build();
    await w.service.refundItems(1, [1]);

    const saved = await w.service.refundItems(1, [2]);

    assert.equal(saved.refundState, 'full');
    assert.equal(w.bus.ofType<ChargeRefunded>(CHARGE_REFUNDED)[1].payload.full, true);
  });

  it('409 Only a paid charge can be refunded', async () => {
    const w = build({ charge: { status: 'pending', paidAt: null } });

    await rejects(w.service.refundItems(1, 'all'), 409, 'Only a paid charge can be refunded');
    assert.equal(w.calls.length, 0);
  });

  it('404 for a charge of another owner', async () => {
    const w = build();

    await assert.rejects(w.service.refundItems(1, 'all', 99), (e: { status?: number }) => e.status === 404);
    assert.equal(w.calls.length, 0);
  });

  it('400 Item #<id> is not part of this charge', async () => {
    const w = build();

    await rejects(w.service.refundItems(1, [1, 55]), 400, 'Item #55 is not part of this charge');
    assert.equal(w.refunds.refunds.length, 0);
  });

  it('409 This item is already refunded', async () => {
    const w = build();
    await w.service.refundItems(1, [1]);

    await rejects(w.service.refundItems(1, [1]), 409, 'This item is already refunded');
    assert.equal(w.calls.length, 1);
  });

  it('409 Nothing left to refund when all is asked and every item is refunded', async () => {
    const w = build();
    await w.service.refundItems(1, 'all');

    await rejects(w.service.refundItems(1, 'all'), 409, 'Nothing left to refund');
  });

  it('409 Nothing left to refund for zero-amount items', async () => {
    const w = build({ items: [[1, 7, '0.00']], charge: { amount: '0.00' } });

    await rejects(w.service.refundItems(1, [1]), 409, 'Nothing left to refund');
    await rejects(w.service.refundItems(1, 'all'), 409, 'Nothing left to refund');
  });

  it('409 The refund exceeds what is left on this charge, counting what Stripe already refunded', async () => {
    const w = build();
    await w.refunds.create({ chargeId: 1, chargeItemId: null, amount: '15.00', source: 'stripe', status: 'succeeded', providerReference: null, ownerId: 6 });

    await rejects(w.service.refundItems(1, [1]), 409, 'The refund exceeds what is left on this charge');
    assert.equal(w.calls.length, 0);
  });

  it('a failed refund does not count against what is left', async () => {
    const w = build({ refuse: 'card gone' });
    await assert.rejects(w.service.refundItems(1, 'all'));
    const second = build();
    await second.refunds.create({ chargeId: 1, chargeItemId: null, amount: '30.00', source: 'panel', status: 'failed', providerReference: null, ownerId: 6 });

    await second.service.refundItems(1, 'all');

    assert.equal(second.calls.length, 1);
  });

  it('502 Stripe refused the refund: <message>, marks the rows failed and changes nothing else', async () => {
    const w = build({ refuse: 'charge_already_refunded' });

    await rejects(w.service.refundItems(1, 'all'), 502, 'Stripe refused the refund: charge_already_refunded');

    assert.deepEqual(w.refunds.refunds.map((r) => r.status), ['failed', 'failed']);
    assert.equal(w.purchases.purchases.length, 2);
    assert.equal(w.items.items.every((i) => i.refundedAt === null), true);
    assert.equal(w.charges.charges[0].refundState, 'none');
    assert.equal(w.bus.published.length, 0);
    assert.equal(w.logged.length, 0);
  });

  it('refunds an off-session charge the same way, against its pi_ reference', async () => {
    const w = build({ charge: { kind: 'off_session', paymentReference: null, providerReference: 'pi_77' } });

    await w.service.refundItems(1, 'all');

    assert.equal(w.calls[0].paymentIntentReference, 'pi_77');
  });
});

describe('RefundService.paymentIntentFor', () => {
  it('prefers the stored payment reference', async () => {
    const w = build({ charge: { paymentReference: 'pi_a', providerReference: 'pi_b' } });

    assert.equal(await w.service.paymentIntentFor(w.charges.charges[0]), 'pi_a');
    assert.deepEqual(w.lookups, []);
  });

  it('asks Stripe for the Checkout Session payment and saves it back', async () => {
    const w = build({ charge: { paymentReference: null, providerReference: 'cs_9' } });

    assert.equal(await w.service.paymentIntentFor(w.charges.charges[0]), 'pi_from_session');
    assert.deepEqual(w.lookups, ['cs_9']);
    assert.equal(w.charges.charges[0].paymentReference, 'pi_from_session');
  });

  it('409 This charge has no payment to refund when nothing resolves', async () => {
    const none = build({ charge: { paymentReference: null, providerReference: null } });
    await rejects(none.service.refundItems(1, 'all'), 409, 'This charge has no payment to refund');

    const noIntent = build({ charge: { paymentReference: null, providerReference: 'cs_9' }, sessionIntent: null });
    await rejects(noIntent.service.refundItems(1, 'all'), 409, 'This charge has no payment to refund');
    assert.equal(noIntent.calls.length, 0);
  });
});

describe('RefundService.recordFromStripe', () => {
  it('a full refund revokes every purchase, marks every item and the charge full, and publishes once', async () => {
    const w = build();

    await w.service.recordFromStripe('pi_1', 3000, { id: 'evt' });

    assert.equal(w.refunds.refunds.length, 1);
    assert.equal(w.refunds.refunds[0].source, 'stripe');
    assert.equal(w.refunds.refunds[0].chargeItemId, null);
    assert.equal(w.refunds.refunds[0].amount.toString(), '30.00');
    assert.equal(w.items.items.every((i) => i.refundedAt !== null), true);
    assert.equal(w.purchases.purchases.length, 0);
    assert.equal(w.charges.charges[0].refundState, 'full');
    const [event] = w.bus.ofType<ChargeRefunded>(CHARGE_REFUNDED);
    assert.equal(event.payload.full, true);
    assert.equal(event.payload.source, 'stripe');
    assert.equal(event.payload.refundedItems.length, 2);
    assert.deepEqual(w.logged.map((e) => e.type), ['webhook_received', 'refunded']);
  });

  it('a partial refund is recorded and revokes nothing', async () => {
    const w = build();

    await w.service.recordFromStripe('pi_1', 500, {});

    assert.equal(w.charges.charges[0].refundState, 'partial');
    assert.equal(w.purchases.purchases.length, 2);
    assert.equal(w.items.items.every((i) => i.refundedAt === null), true);
    const [event] = w.bus.ofType<ChargeRefunded>(CHARGE_REFUNDED);
    assert.equal(event.payload.full, false);
    assert.equal(event.payload.refundAmount, '5.00');
    assert.deepEqual(event.payload.refundedItems, []);
  });

  it('a replay of the same amount records and publishes nothing more', async () => {
    const w = build();
    await w.service.recordFromStripe('pi_1', 500, {});

    await w.service.recordFromStripe('pi_1', 500, {});

    assert.equal(w.refunds.refunds.length, 1);
    assert.equal(w.bus.ofType(CHARGE_REFUNDED).length, 1);
  });

  it('records only the new part of a later, larger cumulative amount', async () => {
    const w = build();
    await w.service.recordFromStripe('pi_1', 500, {});

    await w.service.recordFromStripe('pi_1', 1200, {});

    assert.deepEqual(w.refunds.refunds.map((r) => r.amount.toString()), ['5.00', '7.00']);
  });

  it('does not count a refund made from the panel a second time', async () => {
    const w = build();
    await w.service.refundItems(1, [2]);

    await w.service.recordFromStripe('pi_1', 1000, {});

    assert.equal(w.refunds.refunds.length, 1);
    assert.equal(w.bus.ofType(CHARGE_REFUNDED).length, 1);
    assert.equal(w.purchases.purchases.length, 1);
  });

  it('a panel refund followed by Stripe refunding the rest makes the charge full', async () => {
    const w = build();
    await w.service.refundItems(1, [2]);

    await w.service.recordFromStripe('pi_1', 3000, {});

    assert.equal(w.charges.charges[0].refundState, 'full');
    assert.equal(w.purchases.purchases.length, 0);
    assert.equal(w.refunds.refunds[1].amount.toString(), '20.00');
  });

  it('logs and stops when no charge has the payment', async () => {
    const w = build();

    await w.service.recordFromStripe('pi_unknown', 3000, {});

    assert.equal(w.refunds.refunds.length, 0);
    assert.equal(w.bus.published.length, 0);
  });
});

describe('purchases after a refund', () => {
  it('a revoked purchase no longer counts as owned, unless another purchase of the product stands', async () => {
    const w = build();
    const products = new FakeProductStore();
    products.products.push(product({ id: 7, key: 'pro', ownerId: 6 }), product({ id: 9, key: 'addon', ownerId: 6 }));
    const query = new PurchaseQuery(w.purchases as unknown as PurchaseStore, products as unknown as ProductStore, new FakePriceStore() as unknown as PriceStore);
    const owned = async () => [...(await query.ownedProductIds(8, 6))].sort();
    assert.deepEqual(await owned(), [7, 9]);

    await w.service.refundItems(1, [2]);
    assert.deepEqual(await owned(), [7]);

    // A second charge buys the product again: a new purchase of its own.
    await w.purchases.insertIgnore({ payerId: 8, productId: 9, chargeId: 2, priceId: 2, purchaseKey: Purchase.keyFor(2, 9), ownerId: 6 });
    assert.deepEqual(await owned(), [7, 9]);
    await w.service.refundItems(1, [1]);
    assert.deepEqual(await owned(), [9]);
  });
});

describe('RefundService.paymentIntentFor', () => {
  it('a Stripe failure while looking up the PaymentIntent is a 502 with the refund message', async () => {
    const w = build({ charge: { paymentReference: null, providerReference: 'cs_1' } });
    (w.service as unknown as { stripe: unknown }).stripe = {
      paymentIntentOfCheckout: async () => { throw new Error('Invalid API Key provided'); },
    };
    await rejects(w.service.refundItems(1, 'all', 6), 502, 'Stripe refused the refund: Invalid API Key provided');
    assert.equal(w.refunds.refunds.length, 0);
  });
});

describe('RefundService.recordFromStripe replays', () => {
  it('records one refund row for the same cumulative amount delivered twice', async () => {
    const w = build();
    await w.service.recordFromStripe('pi_1', 500, {});
    await w.service.recordFromStripe('pi_1', 500, {});
    assert.equal(w.refunds.refunds.length, 1);
    assert.equal(w.bus.ofType<ChargeRefunded>(CHARGE_REFUNDED).length, 1);
  });
});

describe('RefundService.refundItems double submit', () => {
  it('409 This item is already refunded when a pending refund of the item is recorded, with no Stripe call', async () => {
    const w = build();
    await w.refunds.create({ chargeId: 1, chargeItemId: 2, amount: '10.00', source: 'panel', status: 'pending', providerReference: null, ownerId: 6 });

    await rejects(w.service.refundItems(1, [2], 6), 409, 'This item is already refunded');

    assert.equal(w.calls.length, 0);
    assert.equal(w.refunds.refunds.length, 1);
    assert.equal(w.bus.published.length, 0);
  });

  it('a failed refund row of the item does not block a new try', async () => {
    const w = build();
    await w.refunds.create({ chargeId: 1, chargeItemId: 2, amount: '10.00', source: 'panel', status: 'failed', providerReference: null, ownerId: 6 });

    await w.service.refundItems(1, [2], 6);

    assert.equal(w.calls.length, 1);
  });

  it('FakeChargeRefundStore.createWithinLimit rejects an item that already has a live row', async () => {
    const store = new FakeChargeRefundStore();
    const row = { chargeId: 1, chargeItemId: 5, amount: '10.00', source: 'panel', status: 'pending', providerReference: null, ownerId: 6 };
    assert.equal((await store.createWithinLimit(1, 10000, [row]))?.length, 1);

    assert.equal(await store.createWithinLimit(1, 10000, [row]), 'duplicate');
    assert.equal(store.refunds.length, 1);
  });
});

describe('RefundService.refundItems zero-amount items', () => {
  it('refunding every item with an amount finishes the zero-amount items and revokes their purchases', async () => {
    const w = build({ charge: { amount: '20.00' }, items: [[1, 7, '20.00'], [2, 9, '0.00']] });

    const saved = await w.service.refundItems(1, [1], 6);

    assert.equal(saved.refundState, 'full');
    assert.equal(w.items.items.every((i) => i.refundedAt !== null), true);
    assert.equal(w.purchases.purchases.length, 0);
    const [event] = w.bus.ofType<ChargeRefunded>(CHARGE_REFUNDED);
    assert.deepEqual(event.payload.refundedItems.map((i) => i.productId), [7]);
  });

  it('a partial refund leaves the zero-amount items and their purchases alone', async () => {
    const w = build({ charge: { amount: '30.00' }, items: [[1, 7, '20.00'], [2, 9, '0.00'], [3, 11, '10.00']] });

    await w.service.refundItems(1, [1], 6);

    assert.equal(w.items.items[1].refundedAt, null);
    assert.deepEqual(w.purchases.purchases.map((p) => p.productId).sort((a, b) => a - b), [9, 11]);
  });
});
