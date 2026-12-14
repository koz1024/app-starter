import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ConflictException } from '@nestjs/common';
import { OneClickChargeService } from '../../application/services/OneClickChargeService';
import { ChargeSettlementService } from '../../application/services/ChargeSettlementService';
import { PurchaseService } from '../../application/services/PurchaseService';
import { PurchaseQuery } from '../../application/queries/PurchaseQuery';
import {
  CHARGE_CREATED, CHARGE_FAILED, CHARGE_PAID, type ChargeCreated, type ChargeFailed,
} from '../../application/events/ChargeEvents';
import { makeCharge } from '../fixtures/Charge.generated';
import { makePaymentCustomer } from '../fixtures/PaymentCustomer.generated';
import { chargeItem, FakePriceStore, FakeProductStore, FakePurchaseStore, product } from '../fixtures/payment';
import type { PriceStore } from '../../infrastructure/stores/PriceStore';
import { RecordingEventBus } from '../../../../shared/events/tests/RecordingEventBus';
import type { Charge } from '../../domain/models/Charge';
import type { ChargeItem } from '../../domain/models/ChargeItem';
import type { ChargeItemStore } from '../../infrastructure/stores/ChargeItemStore';
import type { PurchaseStore } from '../../infrastructure/stores/PurchaseStore';
import type { ProductStore } from '../../infrastructure/stores/ProductStore';
import type { PaymentCustomerStore } from '../../infrastructure/stores/PaymentCustomerStore';
import type {
  OffSessionChargeRequest, OffSessionChargeResult, OffSessionSubscriptionRequest, OffSessionSubscriptionResult,
} from '../../application/gateways/PaymentGateway';
import { testCredentials } from '../fixtures/credentials';

const OWNER = 6;
const CONTEXT = { type: 'order', id: 12, metadata: { orderId: 2, offerStepId: 5 } };

interface Options {
  /** The saved card; none by default. */
  customer?: { paymentMethodReference: string | null } | null;
  /** What the gateway answers, or an error it throws. */
  gateway?: OffSessionChargeResult | Error;
  owned?: boolean;
  /** What the price is worth now (the countdown moves it). */
  amount?: (startedAt: Date | null) => string;
  /** The price is a subscription. */
  recurring?: boolean;
  /** Free-trial days of the recurring price. */
  trialDays?: number | null;
  /** What the recurring price's first payment is (default: the regular 9.00). */
  firstPayment?: string;
  /** What the gateway answers to creating the subscription, or an error it throws. */
  subscription?: OffSessionSubscriptionResult | Error;
  /** Recording the subscription fails. */
  startFails?: boolean;
}

function build(options: Options = {}) {
  const bus = new RecordingEventBus();
  const charges: Charge[] = [];
  const items: ChargeItem[] = [];
  const events: { chargeId: number; type: string; payload: any }[] = [];
  const recordInputs: Record<string, any>[] = [];
  const chargeService = {
    record: async (input: Record<string, any>, lines: { priceId: number; productId: number; amount: string; position: number }[]) => {
      recordInputs.push(input);
      const charge = makeCharge({
        id: charges.length + 1, contextType: input.contextType, contextId: input.contextId, metadata: input.metadata,
        payerId: input.payerId, priceId: input.priceId, providerId: input.providerId, amount: input.amount,
        currencyCode: input.currencyCode, ownerId: input.ownerId, status: 'pending', kind: input.kind ?? 'checkout',
      });
      charges.push(charge);
      lines.forEach((line, i) => items.push(chargeItem({ id: items.length + 1, chargeId: charge.id, ...line })));
      return charge;
    },
    findById: async (id: number) => charges.find((c) => c.id === id)!,
    itemsOf: async (chargeId: number) => items.filter((i) => i.chargeId === chargeId),
    transitionStatus: async (id: number, from: string, status: string) => {
      const current = charges.find((c) => c.id === id)!;
      if (current.status.toString() !== from) return null;
      const next = current.withStatus(status, { paidAt: status === 'paid' ? new Date() : null });
      charges[charges.indexOf(current)] = next;
      return next;
    },
  };
  const chargeEvents = { append: async (chargeId: number, type: string, payload: unknown) => { events.push({ chargeId, type, payload }); } };
  const purchaseStore = new FakePurchaseStore();
  if (options.owned) {
    purchaseStore.purchases.push({ payerId: 8, productId: 7, ownerId: OWNER } as never);
  }
  const chargeItemStore = { findByChargeId: async (id: number) => items.filter((i) => i.chargeId === id) };
  const settlement = new ChargeSettlementService(
    chargeService as never,
    chargeEvents as never,
    new PurchaseService(purchaseStore as unknown as PurchaseStore, chargeItemStore as unknown as ChargeItemStore),
    bus,
  );
  const productStore = new FakeProductStore();
  productStore.products.push(product({ id: 7, key: 'sos', name: 'SOS pack', ownerId: OWNER }));
  const startedAts: (Date | null)[] = [];
  const amount = options.amount ?? (() => '67.00');
  const price = {
    id: 4, productId: 7, providerId: 2, currencyCode: 'USD',
    isRecurring: () => options.recurring === true,
    regularPrice: { toCents: () => 900 },
    billingInterval: 'month', billingIntervalCount: 1,
    trialDays: options.trialDays ?? null,
    firstPaymentAmount: () => {
      const value = options.trialDays ? '0.00' : options.firstPayment ?? '9.00';
      return { toString: () => value };
    },
    effectiveAmount: (_now: Date, startedAt: Date | null) => {
      startedAts.push(startedAt);
      return { toString: () => amount(startedAt) };
    },
  };
  const customers = {
    findByKey: async (providerId: number, payerId: number) => {
      if (options.customer === undefined || options.customer === null) return null;
      return makePaymentCustomer({
        providerId, payerId, customerReference: 'cus_8', paymentMethodReference: options.customer.paymentMethodReference,
      });
    },
  };
  const started: unknown[][] = [];
  const service = new OneClickChargeService(
    chargeService as never,
    chargeEvents as never,
    settlement,
    { findById: async () => ({ type: { toString: () => 'Stripe' }, config: { toJSON: () => ({ secretKey: 'sk' }) } }) } as never,
    { findById: async () => price } as never,
    { findById: async (id: number) => productStore.findById(id) } as never,
    new PurchaseQuery(purchaseStore as unknown as PurchaseStore, productStore as unknown as ProductStore, new FakePriceStore() as unknown as PriceStore),
    customers as unknown as PaymentCustomerStore,
    { ensure: async () => 'prod_7' } as never,
    { start: async (...args: unknown[]) => { started.push(args); if (options.startFails) throw new Error('stripe down'); } } as never,
    bus, testCredentials(),
  );
  const requests: OffSessionChargeRequest[] = [];
  const subscriptionRequests: OffSessionSubscriptionRequest[] = [];
  const coupons: { amountCents: number; currencyCode: string }[] = [];
  (service as unknown as { stripe: unknown }).stripe = {
    createFirstPaymentCoupon: async (_config: unknown, input: { amountCents: number; currencyCode: string }) => {
      coupons.push(input);
      return 'coupon_1';
    },
    createSubscriptionOffSession: async (_config: unknown, request: OffSessionSubscriptionRequest) => {
      subscriptionRequests.push(request);
      const answer = options.subscription ?? { status: 'created', subscriptionReference: 'sub_1', latestPaymentIntent: 'pi_sub' };
      if (answer instanceof Error) throw answer;
      return answer;
    },
    chargeOffSession: async (_config: unknown, request: OffSessionChargeRequest) => {
      requests.push(request);
      const answer = options.gateway ?? { status: 'succeeded', reference: 'pi_1' };
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  return { started, subscriptionRequests, coupons, bus, service, charges, events, requests, recordInputs, purchaseStore, startedAts };
}

const SAVED = { paymentMethodReference: 'pm_1' };
const charge = (service: OneClickChargeService, extra: { countdownStartedAt?: Date | null } = {}) => service.charge({
  context: CONTEXT, payerId: 8, ownerId: OWNER, priceId: 4, ...extra,
});

describe('OneClickChargeService.charge', () => {
  it('charges the saved card without a form, records the purchase and answers paid', async () => {
    const w = build({ customer: SAVED });

    const result = await charge(w.service);

    assert.deepEqual(result, { status: 'paid', chargeId: 1 });
    assert.equal(w.charges[0].status.toString(), 'paid');
    assert.equal(w.charges[0].kind, 'off_session');
    assert.equal(w.purchaseStore.purchases.length, 1);
    assert.equal(w.bus.ofType(CHARGE_PAID).length, 1);
  });

  it('sends the saved customer and card, the amount in cents, the product name and the charge id', async () => {
    const w = build({ customer: SAVED });

    await charge(w.service);

    assert.deepEqual(w.requests, [{
      customerReference: 'cus_8', paymentMethodReference: 'pm_1', amountCents: 6700, currencyCode: 'USD',
      chargeId: 1, description: 'SOS pack',
    }]);
  });

  it('records the context of the asking module on the charge and announces it as created, off-session', async () => {
    const w = build({ customer: SAVED });

    await charge(w.service);

    assert.equal(w.charges[0].contextType, 'order');
    assert.equal(w.charges[0].contextId, 12);
    assert.deepEqual(w.charges[0].metadata.toJSON(), { orderId: 2, offerStepId: 5 });
    const [created] = w.bus.ofType<ChargeCreated>(CHARGE_CREATED);
    assert.equal(created.payload.kind, 'off_session');
    assert.deepEqual(created.payload.items, [{ priceId: 4, productId: 7, amount: '67.00' }]);
    assert.deepEqual(w.events.map((e) => e.type), ['created', 'webhook_received', 'paid']);
  });

  it('prices the charge from the moment the countdown began', async () => {
    const shownAt = new Date('2024-01-01T10:00:00Z');
    const w = build({ customer: SAVED, amount: (startedAt) => (startedAt === shownAt ? '47.00' : '67.00') });

    await charge(w.service, { countdownStartedAt: shownAt });

    assert.equal(w.charges[0].amount.toString(), '47.00');
    assert.equal(w.requests[0].amountCents, 4700);
  });

  it('refuses 409 when the payer already owns the product, and charges nothing', async () => {
    const w = build({ customer: SAVED, owned: true });

    await assert.rejects(
      () => charge(w.service),
      (e: Error) => e instanceof ConflictException && e.message === 'You already own this product',
    );

    assert.equal(w.charges.length, 0);
    assert.equal(w.requests.length, 0);
  });

  it('asks for a Checkout when there is no customer, and creates no charge', async () => {
    const w = build({ customer: null });

    assert.deepEqual(await charge(w.service), { status: 'needs_checkout', reason: 'no_saved_card' });
    assert.equal(w.charges.length, 0);
    assert.equal(w.requests.length, 0);
    assert.equal(w.bus.published.length, 0);
  });

  it('asks for a Checkout when the customer has no saved card, and creates no charge', async () => {
    const w = build({ customer: { paymentMethodReference: null } });

    assert.deepEqual(await charge(w.service), { status: 'needs_checkout', reason: 'no_saved_card' });
    assert.equal(w.charges.length, 0);
  });

  it('a declined card fails the charge, publishes payment.charge.failed and asks for a Checkout', async () => {
    const w = build({ customer: SAVED, gateway: { status: 'failed', code: 'card_declined', reference: 'pi_1' } });

    const result = await charge(w.service);

    assert.deepEqual(result, { status: 'needs_checkout', reason: 'declined' });
    assert.equal(w.charges[0].status.toString(), 'failed');
    const [failed] = w.bus.ofType<ChargeFailed>(CHARGE_FAILED);
    assert.equal(failed.payload.chargeId, 1);
    assert.equal(failed.payload.kind, 'off_session');
    assert.equal(w.purchaseStore.purchases.length, 0);
    assert.equal(w.bus.ofType(CHARGE_PAID).length, 0);
  });

  it('a card that needs authentication fails the charge and says so', async () => {
    const w = build({ customer: SAVED, gateway: { status: 'failed', code: 'authentication_required', reference: 'pi_1' } });

    assert.deepEqual(await charge(w.service), { status: 'needs_checkout', reason: 'authentication_required' });
    assert.equal(w.charges[0].status.toString(), 'failed');
    assert.equal(w.bus.ofType(CHARGE_FAILED).length, 1);
  });

  it('a failure that is not a card refusal leaves the charge pending, announces no outcome and asks for a Checkout', async () => {
    const w = build({ customer: SAVED, gateway: new Error('network down') });

    assert.deepEqual(await charge(w.service), { status: 'needs_checkout', reason: 'error' });
    assert.equal(w.charges[0].status.toString(), 'pending');
    assert.equal(w.bus.ofType(CHARGE_FAILED).length, 0);
    assert.equal(w.bus.ofType(CHARGE_PAID).length, 0);
  });
});

describe('OneClickChargeService.charge for a recurring price', () => {
  const recurring = { customer: SAVED, recurring: true };

  it('creates the subscription on the saved card, settles the first payment and starts it', async () => {
    const w = build(recurring);

    const result = await charge(w.service);

    assert.deepEqual(result, { status: 'paid', chargeId: 1 });
    assert.equal(w.charges[0].kind, 'off_session');
    assert.equal(w.charges[0].amount.toString(), '9.00');
    assert.equal(w.charges[0].status.toString(), 'paid');
    assert.equal(w.bus.ofType(CHARGE_CREATED).length, 1);
    assert.deepEqual(w.subscriptionRequests, [{
      customerReference: 'cus_8', paymentMethodReference: 'pm_1', productReference: 'prod_7', unitAmountCents: 900,
      currencyCode: 'USD', interval: 'month', intervalCount: 1, trialDays: null, couponReference: null, chargeId: 1,
    }]);
    assert.equal(w.requests.length, 0);
    assert.equal(w.started.length, 1);
    assert.equal((w.started[0][0] as Charge).id, 1);
    assert.equal(w.started[0][1], 'sub_1');
  });

  it('keeps the paid charge and answers paid when recording the subscription fails (the notice recovers it)', async () => {
    const w = build({ ...recurring, startFails: true });

    const result = await charge(w.service);

    assert.deepEqual(result, { status: 'paid', chargeId: 1 });
    assert.equal(w.charges[0].status.toString(), 'paid');
  });

  it('records a 0.00 charge and sends the trial days for a free trial, with no coupon', async () => {
    const w = build({ ...recurring, trialDays: 7 });

    await charge(w.service);

    assert.equal(w.charges[0].amount.toString(), '0.00');
    assert.equal(w.subscriptionRequests[0].trialDays, 7);
    assert.equal(w.subscriptionRequests[0].unitAmountCents, 900);
    assert.equal(w.subscriptionRequests[0].couponReference, null);
    assert.equal(w.coupons.length, 0);
  });

  it('takes the first-payment discount off the first invoice only, through a coupon', async () => {
    const w = build({ ...recurring, firstPayment: '5.00' });

    await charge(w.service);

    assert.deepEqual(w.coupons, [{ amountCents: 400, currencyCode: 'USD' }]);
    assert.equal(w.charges[0].amount.toString(), '5.00');
    assert.equal(w.subscriptionRequests[0].couponReference, 'coupon_1');
    assert.equal(w.subscriptionRequests[0].unitAmountCents, 900);
  });

  it('falls back to Checkout, with a failed charge, when the card is declined', async () => {
    const w = build({ ...recurring, subscription: { status: 'failed', code: 'card_declined' } });

    assert.deepEqual(await charge(w.service), { status: 'needs_checkout', reason: 'declined' });
    assert.equal(w.charges[0].status.toString(), 'failed');
    assert.equal(w.started.length, 0);
    assert.equal(w.purchaseStore.purchases.length, 0);
  });

  it('falls back to Checkout when Stripe requires authentication', async () => {
    const w = build({ ...recurring, subscription: { status: 'failed', code: 'authentication_required' } });

    assert.deepEqual(await charge(w.service), { status: 'needs_checkout', reason: 'authentication_required' });
    assert.equal(w.charges[0].status.toString(), 'failed');
  });

  it('with no saved card, falls back to Checkout and creates no charge', async () => {
    const w = build({ customer: null, recurring: true });

    assert.deepEqual(await charge(w.service), { status: 'needs_checkout', reason: 'no_saved_card' });
    assert.equal(w.charges.length, 0);
    assert.equal(w.subscriptionRequests.length, 0);
  });

  it('refuses with 409 when the payer already owns the product', async () => {
    const w = build({ ...recurring, owned: true });

    await assert.rejects(() => charge(w.service), ConflictException);
    assert.equal(w.charges.length, 0);
  });

  it('leaves the charge pending on an error that is not a card refusal, for the webhook to recover', async () => {
    const w = build({ ...recurring, subscription: new Error('network down') });

    assert.deepEqual(await charge(w.service), { status: 'needs_checkout', reason: 'error' });
    assert.equal(w.charges[0].status.toString(), 'pending');
    assert.equal(w.started.length, 0);
    assert.equal(w.bus.ofType(CHARGE_FAILED).length, 0);
  });
});
