import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SubscriptionService } from '../../application/services/SubscriptionService';
import { RenewalService, type PaidInvoice } from '../../application/services/RenewalService';
import { ChargeService } from '../../application/services/ChargeService';
import { ChargeSettlementService } from '../../application/services/ChargeSettlementService';
import { PurchaseService } from '../../application/services/PurchaseService';
import type { ChargeStore } from '../../infrastructure/stores/ChargeStore';
import type { ChargeItemStore } from '../../infrastructure/stores/ChargeItemStore';
import type { PurchaseStore } from '../../infrastructure/stores/PurchaseStore';
import type { SubscriptionStore } from '../../infrastructure/stores/SubscriptionStore';
import type { ProviderSubscription } from '../../application/gateways/PaymentGateway';
import {
  SUBSCRIPTION_CANCELED, SUBSCRIPTION_ENDED, SUBSCRIPTION_PAYMENT_FAILED, SUBSCRIPTION_RENEWED, SUBSCRIPTION_STARTED,
  type SubscriptionCanceled, type SubscriptionEnded, type SubscriptionPaymentFailed, type SubscriptionRenewed, type SubscriptionStarted,
} from '../../application/events/SubscriptionEvents';
import { CHARGE_CREATED, CHARGE_PAID } from '../../application/events/ChargeEvents';
import { FakeChargeStore, FakePurchaseStore } from '../fixtures/payment';
import { FakeSubscriptionStore } from '../fixtures/subscriptions';
import { makeCharge } from '../fixtures/Charge.generated';
import { RecordingEventBus } from '../../../../shared/events/tests/RecordingEventBus';
import { testCredentials } from '../fixtures/credentials';

const PERIOD_END = new Date('2025-02-01T00:00:00Z');

function build(options: { remote?: Partial<ProviderSubscription>; firstAmount?: string; invoiceIntent?: string | null; invoiceLookupFails?: boolean } = {}) {
  const bus = new RecordingEventBus();
  const chargeStore = new FakeChargeStore();
  const chargeItems = { findByChargeId: async (id: number) => chargeStore.items.filter((i) => i.chargeId === id).sort((a, b) => a.position - b.position) };
  const chargeService = new ChargeService(chargeStore as unknown as ChargeStore, chargeItems as unknown as ChargeItemStore);
  const purchaseStore = new FakePurchaseStore();
  const purchaseService = new PurchaseService(purchaseStore as unknown as PurchaseStore, chargeItems as unknown as ChargeItemStore);
  const subscriptions = new FakeSubscriptionStore();
  const remembered: unknown[] = [];
  const customers = { rememberCardFromSubscription: async (_p: unknown, payerId: number, method: unknown) => { remembered.push({ payerId, method }); } };
  const remote: ProviderSubscription = {
    status: 'active', currentPeriodEnd: PERIOD_END, cancelAtPeriodEnd: false,
    paymentMethod: { reference: 'pm_1', brand: 'visa', last4: '4242' }, latestPaymentIntent: 'pi_first', ...options.remote,
  };
  const providers = { findById: async () => ({ type: { toString: () => 'Stripe' }, config: { toJSON: () => ({ secretKey: 'sk' }) } }) };
  const settlement = new ChargeSettlementService(chargeService, { append: async () => undefined } as never, purchaseService, bus);
  const service = new SubscriptionService(
    subscriptions as unknown as SubscriptionStore, chargeService, settlement, providers as never, purchaseService, customers as never, bus, testCredentials(),
  );
  (service as unknown as { stripe: unknown }).stripe = { retrieveSubscription: async () => remote };
  const renewals = new RenewalService(subscriptions as unknown as SubscriptionStore, service, chargeService, settlement, providers as never, bus, testCredentials());
  const invoiceLookups: string[] = [];
  (renewals as unknown as { stripe: unknown }).stripe = {
    paymentIntentOfInvoice: async (_config: unknown, ref: string) => {
      invoiceLookups.push(ref);
      if (options.invoiceLookupFails) throw new Error('Stripe is down');
      return options.invoiceIntent === undefined ? 'pi_from_invoice' : options.invoiceIntent;
    },
  };
  return { invoiceLookups, bus, chargeStore, chargeService, purchaseStore, subscriptions, remembered, service, settlement, renewals, remote };
}

/** A Checkout charge for the subscription's product (7), settled paid, with its purchase recorded. */
async function checkoutCharge(w: ReturnType<typeof build>, amount = '9.00') {
  const charge = await w.chargeService.record({
    contextType: 'order', contextId: 12, metadata: '{"orderId":2}', payerId: 8, priceId: 4, providerId: 2,
    amount, currencyCode: 'USD', ownerId: 6,
  }, [{ priceId: 4, productId: 7, amount, position: 0 }]);
  return w.settlement.settle(charge.id, 'paid', 'cs_1', {});
}

const invoice = (overrides: Partial<PaidInvoice> = {}): PaidInvoice => ({
  id: 'in_2', billingReason: 'subscription_cycle', subscriptionReference: 'sub_1', amountPaidCents: 900, paymentIntent: 'pi_renew', ...overrides,
});

describe('SubscriptionService.start', () => {
  it('stores the subscription, ties the charge\'s purchase to it, keeps the card and announces it', async () => {
    const w = build();
    const charge = await checkoutCharge(w);

    const subscription = await w.service.start(charge, 'sub_1');

    assert.equal(subscription.status, 'active');
    assert.equal(subscription.productId, 7);
    assert.equal(subscription.firstChargeId, charge.id);
    assert.equal(w.purchaseStore.purchases[0].subscriptionId, subscription.id);
    assert.deepEqual(w.remembered, [{ payerId: 8, method: { reference: 'pm_1', brand: 'visa', last4: '4242' } }]);
    assert.equal((await w.chargeService.findById(charge.id)).paymentReference, 'pi_first');
    assert.equal(subscription.firstChargeId, charge.id);
    const [started] = w.bus.ofType<SubscriptionStarted>(SUBSCRIPTION_STARTED);
    assert.equal(started.payload.subscriptionId, subscription.id);
    assert.equal(started.payload.contextType, 'order');
    assert.deepEqual(started.payload.metadata, { orderId: 2 });
    assert.equal(started.payload.trialEndsAt, null);
  });

  it('records the first paid charge when the amount is above 0.00', async () => {
    const w = build();
    const charge = await checkoutCharge(w);
    await w.service.start(charge, 'sub_1');
    assert.equal(w.subscriptions.subscriptions[0].firstPaidChargeId, charge.id);
  });

  it('starts a free trial at 0.00: no first paid charge, and the event carries the trial end', async () => {
    const w = build({ remote: { status: 'trialing' } });
    const charge = await checkoutCharge(w, '0.00');

    await w.service.start(charge, 'sub_1');

    assert.equal(w.subscriptions.subscriptions[0].firstPaidChargeId, null);
    assert.equal(w.subscriptions.subscriptions[0].grantsAccess(), true);
    assert.deepEqual(w.bus.ofType<SubscriptionStarted>(SUBSCRIPTION_STARTED)[0].payload.trialEndsAt, PERIOD_END);
  });

  it('is idempotent: a replay adds no second subscription and announces nothing more', async () => {
    const w = build();
    const charge = await checkoutCharge(w);
    await w.service.start(charge, 'sub_1');
    await w.service.start(charge, 'sub_1');

    assert.equal(w.subscriptions.subscriptions.length, 1);
    assert.equal(w.bus.ofType(SUBSCRIPTION_STARTED).length, 1);
  });
});

describe('SubscriptionService.adoptFromWebhook', () => {
  /** A one-click charge, still pending: the answer to its subscription was lost. */
  async function pending(w: ReturnType<typeof build>, kind = 'off_session') {
    return w.chargeService.record({
      contextType: 'order', contextId: 12, metadata: '{"orderId":2}', payerId: 8, priceId: 4, providerId: 2,
      amount: '9.00', currencyCode: 'USD', ownerId: 6, kind,
    }, [{ priceId: 4, productId: 7, amount: '9.00', position: 0 }]);
  }

  it('settles the pending one-click charge as paid and starts the subscription it points at', async () => {
    const w = build();
    const charge = await pending(w);

    const subscription = await w.service.adoptFromWebhook({ id: 'sub_9', metadata: { chargeId: String(charge.id) } }, 2);

    assert.equal(subscription!.subscriptionReference, 'sub_9');
    assert.equal((await w.chargeService.findById(charge.id)).status.toString(), 'paid');
    assert.equal(w.purchaseStore.purchases[0].subscriptionId, subscription!.id);
    assert.equal(w.bus.ofType(SUBSCRIPTION_STARTED).length, 1);
  });

  it('ignores a subscription that is already recorded', async () => {
    const w = build();
    const charge = await pending(w);
    await w.service.adoptFromWebhook({ id: 'sub_9', metadata: { chargeId: String(charge.id) } }, 2);

    const again = await w.service.adoptFromWebhook({ id: 'sub_9', metadata: { chargeId: String(charge.id) } }, 2);

    assert.equal(again, null);
    assert.equal(w.subscriptions.subscriptions.length, 1);
    assert.equal(w.bus.ofType(SUBSCRIPTION_STARTED).length, 1);
  });

  it('starts again a charge already paid whose subscription was not recorded, once', async () => {
    const w = build();
    const charge = await pending(w);
    await w.settlement.settle(charge.id, 'paid', 'sub_9', {});

    const subscription = await w.service.adoptFromWebhook({ id: 'sub_9', metadata: { chargeId: String(charge.id) } }, 2);

    assert.equal(subscription!.subscriptionReference, 'sub_9');
    assert.equal(w.bus.ofType(SUBSCRIPTION_STARTED).length, 1);
    assert.equal(await w.service.adoptFromWebhook({ id: 'sub_9', metadata: { chargeId: String(charge.id) } }, 2), null);
    assert.equal(w.subscriptions.subscriptions.length, 1);
  });

  it('starts no second subscription for a charge that already has one under another reference', async () => {
    const w = build();
    const charge = await pending(w);
    await w.service.adoptFromWebhook({ id: 'sub_A', metadata: { chargeId: String(charge.id) } }, 2);

    const second = await w.service.adoptFromWebhook({ id: 'sub_B', metadata: { chargeId: String(charge.id) } }, 2);

    assert.equal(second, null);
    assert.equal(w.subscriptions.subscriptions.length, 1);
    assert.equal(w.subscriptions.subscriptions[0].subscriptionReference, 'sub_A');
    assert.equal(w.bus.ofType(SUBSCRIPTION_STARTED).length, 1);
  });

  it('ignores a charge that is not pending or paid, not off_session, of another provider, or missing', async () => {
    const w = build();
    const settled = await pending(w);
    await w.settlement.settle(settled.id, 'failed', null, {});
    const checkout = await pending(w, 'checkout');
    const foreign = await pending(w);

    assert.equal(await w.service.adoptFromWebhook({ id: 'sub_1', metadata: { chargeId: String(settled.id) } }, 2), null);
    assert.equal(await w.service.adoptFromWebhook({ id: 'sub_2', metadata: { chargeId: String(checkout.id) } }, 2), null);
    assert.equal(await w.service.adoptFromWebhook({ id: 'sub_3', metadata: { chargeId: String(foreign.id) } }, 99), null);
    assert.equal(await w.service.adoptFromWebhook({ id: 'sub_4', metadata: { chargeId: '4040' } }, 2), null);
    assert.equal(await w.service.adoptFromWebhook({ id: 'sub_5', metadata: {} }, 2), null);
    assert.equal(await w.service.adoptFromWebhook({ id: 'sub_6', metadata: null }, 2), null);
    assert.equal(w.subscriptions.subscriptions.length, 0);
    assert.equal((await w.chargeService.findById(checkout.id)).status.toString(), 'pending');
  });
});

describe('RenewalService.recordInvoicePaid', () => {
  async function started() {
    const w = build();
    const charge = await checkoutCharge(w);
    await w.service.start(charge, 'sub_1');
    w.bus.published.length = 0;
    return { w, first: charge };
  }

  it('records a paid renewal charge with the first charge\'s context, and announces payment.subscription.renewed', async () => {
    const { w, first } = await started();

    await w.renewals.recordInvoicePaid(invoice(), {});

    const renewal = w.chargeStore.charges.find((c) => c.kind === 'renewal')!;
    assert.equal(renewal.status.toString(), 'paid');
    assert.equal(renewal.amount.toString(), '9.00');
    assert.equal(renewal.subscriptionId, 1);
    assert.equal(renewal.providerReference, 'in_2');
    assert.equal(renewal.paymentReference, 'pi_renew');
    assert.equal(renewal.contextId, first.contextId);
    assert.deepEqual(renewal.metadata.toJSON(), { orderId: 2 });
    const [renewed] = w.bus.ofType<SubscriptionRenewed>(SUBSCRIPTION_RENEWED);
    assert.deepEqual([renewed.payload.chargeId, renewed.payload.amount, renewed.payload.currencyCode], [renewal.id, '9.00', 'USD']);
  });

  it('asks the gateway for the invoice\'s payment when the notice carried none, so the renewal can be refunded', async () => {
    const { w } = await started();
    await w.renewals.recordInvoicePaid(invoice({ paymentIntent: null }), {});
    const renewal = w.chargeStore.charges.find((c) => c.kind === 'renewal')!;
    assert.deepEqual(w.invoiceLookups, ['in_2']);
    assert.equal(renewal.paymentReference, 'pi_from_invoice');
  });

  it('does not call the gateway when the notice carried the payment', async () => {
    const { w } = await started();
    await w.renewals.recordInvoicePaid(invoice(), {});
    assert.deepEqual(w.invoiceLookups, []);
  });

  it('keeps the renewal, with no payment reference, when the lookup fails', async () => {
    const w = build({ invoiceLookupFails: true });
    const charge = await checkoutCharge(w);
    await w.service.start(charge, 'sub_1');
    w.bus.published.length = 0;
    await w.renewals.recordInvoicePaid(invoice({ paymentIntent: null }), {});
    const renewal = w.chargeStore.charges.find((c) => c.kind === 'renewal')!;
    assert.equal(renewal.status.toString(), 'paid');
    assert.equal(renewal.paymentReference, null);
    assert.equal(w.bus.ofType(SUBSCRIPTION_RENEWED).length, 1);
  });

  it('creates no purchase and publishes no payment.charge.created', async () => {
    const { w } = await started();
    const before = w.purchaseStore.purchases.length;

    await w.renewals.recordInvoicePaid(invoice(), {});

    assert.equal(w.purchaseStore.purchases.length, before);
    assert.equal(w.bus.ofType(CHARGE_CREATED).length, 0);
    assert.equal(w.bus.ofType(CHARGE_PAID).length, 1);
  });

  it('skips the first invoice (billing_reason subscription_create): it is the Checkout\'s charge', async () => {
    const { w } = await started();
    await w.renewals.recordInvoicePaid(invoice({ billingReason: 'subscription_create' }), {});
    assert.equal(w.chargeStore.charges.filter((c) => c.kind === 'renewal').length, 0);
    assert.equal(w.bus.ofType(SUBSCRIPTION_RENEWED).length, 0);
  });

  it('is idempotent: the same invoice twice gives one charge and one event', async () => {
    const { w } = await started();
    await w.renewals.recordInvoicePaid(invoice(), {});
    await w.renewals.recordInvoicePaid(invoice(), {});
    assert.equal(w.chargeStore.charges.filter((c) => c.kind === 'renewal').length, 1);
    assert.equal(w.bus.ofType(SUBSCRIPTION_RENEWED).length, 1);
  });

  it('ignores an invoice of an unknown subscription', async () => {
    const { w } = await started();
    await w.renewals.recordInvoicePaid(invoice({ subscriptionReference: 'sub_other' }), {});
    assert.equal(w.chargeStore.charges.filter((c) => c.kind === 'renewal').length, 0);
  });

  it('sets the first paid charge after a free trial, on the first renewal that pays', async () => {
    const w = build({ remote: { status: 'trialing' } });
    const charge = await checkoutCharge(w, '0.00');
    await w.service.start(charge, 'sub_1');

    await w.renewals.recordInvoicePaid(invoice(), {});

    const renewal = w.chargeStore.charges.find((c) => c.kind === 'renewal')!;
    assert.equal(w.subscriptions.subscriptions[0].firstPaidChargeId, renewal.id);
  });
});

describe('PurchaseService: renewals and refunds', () => {
  it('records no purchase for a renewal charge', async () => {
    const w = build();
    const purchases = new PurchaseService(w.purchaseStore as unknown as PurchaseStore, { findByChargeId: async () => [] } as never);
    assert.deepEqual(await purchases.recordForCharge(makeCharge({ id: 9, kind: 'renewal' })), []);
    assert.equal(w.purchaseStore.inserts, 0);
  });

  it('revoke leaves a subscription\'s purchase alone and revokes the others of the charge', async () => {
    const w = build();
    const charge = await w.chargeService.record({
      contextType: 'order', contextId: 12, metadata: '{}', payerId: 8, priceId: 4, providerId: 2,
      amount: '12.00', currencyCode: 'USD', ownerId: 6,
    }, [
      { priceId: 4, productId: 7, amount: '9.00', position: 0 },
      { priceId: 5, productId: 9, amount: '3.00', position: 1 },
    ]);
    const paid = await w.settlement.settle(charge.id, 'paid', 'cs_1', {});
    await w.service.start(paid, 'sub_1');
    const purchases = new PurchaseService(w.purchaseStore as unknown as PurchaseStore, { findByChargeId: async () => [] } as never);

    await purchases.revoke(charge.id, [7, 9]);

    assert.deepEqual(w.purchaseStore.purchases.map((p) => p.productId), [7]);
  });
});

describe('SubscriptionService.sync: cancel and end flips', () => {
  async function active() {
    const w = build();
    await w.service.start(await checkoutCharge(w), 'sub_1');
    w.bus.published.length = 0;
    return w;
  }
  const state = (overrides: Partial<{ status: string; cancelAtPeriodEnd: boolean }> = {}) => ({
    status: 'active', currentPeriodEnd: PERIOD_END, cancelAtPeriodEnd: false, ...overrides,
  });

  it('publishes canceled once when cancelling at period end is set, and keeps access', async () => {
    const w = await active();

    await w.service.sync('sub_1', state({ cancelAtPeriodEnd: true }));
    await w.service.sync('sub_1', state({ cancelAtPeriodEnd: true }));

    const canceled = w.bus.ofType<SubscriptionCanceled>(SUBSCRIPTION_CANCELED);
    assert.equal(canceled.length, 1);
    assert.equal(canceled[0].payload.atPeriodEnd, true);
    assert.deepEqual(canceled[0].payload.endsAt, PERIOD_END);
    assert.equal(w.subscriptions.subscriptions[0].grantsAccess(), true);
    assert.equal(w.bus.ofType(SUBSCRIPTION_ENDED).length, 0);
  });

  it('resuming clears the cancel mark with no event, and cancelling again announces again', async () => {
    const w = await active();
    await w.service.sync('sub_1', state({ cancelAtPeriodEnd: true }));
    await w.service.sync('sub_1', state());
    assert.equal(w.subscriptions.subscriptions[0].canceledAt, null);
    assert.equal(w.bus.ofType(SUBSCRIPTION_CANCELED).length, 1);

    await w.service.sync('sub_1', state({ cancelAtPeriodEnd: true }));
    assert.equal(w.bus.ofType(SUBSCRIPTION_CANCELED).length, 2);
  });

  it('publishes ended once when the subscription is canceled, and canceled too if it was not already', async () => {
    const w = await active();

    await w.service.sync('sub_1', state({ status: 'canceled' }));
    await w.service.sync('sub_1', state({ status: 'canceled' }));

    const [canceled] = w.bus.ofType<SubscriptionCanceled>(SUBSCRIPTION_CANCELED);
    assert.equal(canceled.payload.atPeriodEnd, false);
    assert.equal(w.bus.ofType(SUBSCRIPTION_CANCELED).length, 1);
    assert.equal(w.bus.ofType<SubscriptionEnded>(SUBSCRIPTION_ENDED).length, 1);
    assert.equal(w.subscriptions.subscriptions[0].grantsAccess(), false);
    assert.notEqual(w.subscriptions.subscriptions[0].endedAt, null);
  });

  it('after cancel at period end, the period ending publishes ended but not canceled again', async () => {
    const w = await active();
    await w.service.sync('sub_1', state({ cancelAtPeriodEnd: true }));
    await w.service.sync('sub_1', state({ status: 'canceled', cancelAtPeriodEnd: false }));

    assert.equal(w.bus.ofType(SUBSCRIPTION_CANCELED).length, 1);
    assert.equal(w.bus.ofType(SUBSCRIPTION_ENDED).length, 1);
  });

  it('an unpaid subscription ends and loses access; past_due keeps it with no event', async () => {
    const w = await active();
    await w.service.sync('sub_1', state({ status: 'past_due' }));
    assert.equal(w.subscriptions.subscriptions[0].grantsAccess(), true);
    assert.equal(w.bus.ofType(SUBSCRIPTION_ENDED).length, 0);

    await w.service.sync('sub_1', state({ status: 'unpaid' }));
    assert.equal(w.subscriptions.subscriptions[0].grantsAccess(), false);
    assert.equal(w.bus.ofType(SUBSCRIPTION_ENDED).length, 1);
  });

  it('a concurrent sync that wrote first publishes the flip, and this one publishes nothing', async () => {
    const w = await active();
    const now = new Date();
    w.subscriptions.loseNextApply = () => ({ status: 'canceled', canceledAt: now, endedAt: now });
    // The rival's write is not announced by it in this test; ours re-reads and finds both flips taken.
    await w.service.sync('sub_1', state({ status: 'canceled' }));

    assert.equal(w.bus.ofType(SUBSCRIPTION_CANCELED).length, 0);
    assert.equal(w.bus.ofType(SUBSCRIPTION_ENDED).length, 0);
  });

  it('ignores an unknown subscription', async () => {
    const w = await active();
    assert.equal(await w.service.sync('sub_nope', state({ status: 'canceled' })), null);
    assert.equal(w.bus.published.length, 0);
  });
});

describe('SubscriptionService.recordPaymentFailed', () => {
  const failure = (attemptCount: number, invoiceId = 'in_3') => ({ invoiceId, attemptCount, amountCents: 900, currencyCode: 'USD' });

  it('publishes payment_failed once per attempt, creates no charge, and changes no access', async () => {
    const w = build();
    await w.service.start(await checkoutCharge(w), 'sub_1');
    const charges = w.chargeStore.charges.length;
    w.bus.published.length = 0;

    await w.service.recordPaymentFailed('sub_1', failure(1));
    await w.service.recordPaymentFailed('sub_1', failure(1));
    await w.service.recordPaymentFailed('sub_1', failure(2));

    const events = w.bus.ofType<SubscriptionPaymentFailed>(SUBSCRIPTION_PAYMENT_FAILED);
    assert.deepEqual(events.map((e) => e.payload.failureKey), ['in_3:1', 'in_3:2']);
    assert.deepEqual([events[0].payload.amount, events[0].payload.attemptCount], ['9.00', 1]);
    assert.equal(w.chargeStore.charges.length, charges);
    assert.equal(w.subscriptions.subscriptions[0].grantsAccess(), true);
  });
});
