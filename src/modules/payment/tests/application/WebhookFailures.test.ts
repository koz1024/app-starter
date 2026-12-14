import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Stripe from 'stripe';
import { WebhookService } from '../../application/services/WebhookService';
import { ChargeSettlementService } from '../../application/services/ChargeSettlementService';
import type { PaymentCustomerService } from '../../application/services/PaymentCustomerService';
import type { ProviderStore } from '../../infrastructure/stores/ProviderStore';
import type { RefundService } from '../../application/services/RefundService';
import type { ChargeService } from '../../application/services/ChargeService';
import { PurchaseService } from '../../application/services/PurchaseService';
import type { PurchaseStore } from '../../infrastructure/stores/PurchaseStore';
import type { ChargeItemStore } from '../../infrastructure/stores/ChargeItemStore';
import { chargeItem, FakeChargeItemStore, FakePurchaseStore } from '../fixtures/payment';
import type { ChargeEventService } from '../../application/services/ChargeEventService';
import type { Charge } from '../../domain/models/Charge';
import { CHARGE_FAILED, CHARGE_PAID, type ChargeFailed } from '../../application/events/ChargeEvents';
import { makeCharge } from '../fixtures/Charge.generated';
import { RecordingEventBus } from '../../../../shared/events/tests/RecordingEventBus';
import { testCredentials } from '../fixtures/credentials';

const SECRET = 'whsec_test_secret';

/** A webhook service whose one Stripe provider has the secret the test signs with. */
function build(charge: Charge) {
  const bus = new RecordingEventBus();
  let current = charge;
  const chargeService = {
    findById: async () => current,
    transitionStatus: async (_id: number, _from: string, status: string, extras: { paymentReference?: string | null } = {}) => {
      current = current.withStatus(status, { paidAt: status === 'paid' ? new Date() : null, paymentReference: extras.paymentReference });
      return current;
    },
  } as unknown as ChargeService;
  const items = new FakeChargeItemStore();
  items.items.push(chargeItem({ id: 1, chargeId: 3, priceId: 4, productId: 7, amount: '19.99' }));
  const purchases = new FakePurchaseStore();
  const purchaseService = new PurchaseService(purchases as unknown as PurchaseStore, items as unknown as ChargeItemStore);
  (chargeService as { itemsOf?: unknown }).itemsOf = (id: number) => items.findByChargeId(id);
  const logged: string[] = [];
  const chargeEvents = { append: async (_id: number, type: string) => { logged.push(type); } } as unknown as ChargeEventService;
  const providers = {
    findAll: async () => [{
      type: { isStripe: () => true },
      config: { toJSON: () => ({ secretKey: 'sk_test_x', webhookSecret: SECRET }) },
    }],
  } as unknown as ProviderStore;
  const remembered: { payerId: number; intent: string; paid: boolean }[] = [];
  const customers = {
    rememberCard: async (_provider: unknown, payerId: number, intent: string) => {
      remembered.push({ payerId, intent, paid: current.status.isPaid() });
    },
  } as unknown as PaymentCustomerService;
  const refunds: unknown[][] = [];
  const settlement = new ChargeSettlementService(chargeService, chargeEvents, purchaseService, bus);
  return { bus, logged, remembered, refunds, service: new WebhookService(providers, chargeService, chargeEvents, settlement, customers, { recordFromStripe: async (...args: unknown[]) => { refunds.push(args); } } as unknown as RefundService, {} as never, {} as never, testCredentials()), charge: () => current, purchases };
}

/** The raw body and `Stripe-Signature` header Stripe would send for this event. */
function signed(type: string, object: Record<string, unknown>) {
  const payload = JSON.stringify({ id: 'evt_1', object: 'event', type, data: { object } });
  const signature = new Stripe('sk_test_x').webhooks.generateTestHeaderString({ payload, secret: SECRET });
  return { body: Buffer.from(payload), signature };
}

const pendingFields = () => ({
  id: 3, contextType: 'order', contextId: 12, metadata: '{"orderId":2}', payerId: 8, priceId: 4,
  amount: '19.99', currencyCode: 'USD', ownerId: 6, status: 'pending',
});
const pending = () => makeCharge(pendingFields());

describe('WebhookService.handleStripe: failed payments', () => {
  it('settles the charge failed and publishes payment.charge.failed on payment_intent.payment_failed', async () => {
    const w = build(pending());
    const { body, signature } = signed('payment_intent.payment_failed', { id: 'pi_1', object: 'payment_intent', metadata: { chargeId: '3' } });

    await w.service.handleStripe(body, signature);

    assert.equal(w.charge().status.toString(), 'failed');
    const [failed] = w.bus.ofType<ChargeFailed>(CHARGE_FAILED);
    assert.equal(failed.payload.chargeId, 3);
    assert.equal(failed.payload.contextType, 'order');
    assert.deepEqual(failed.payload.metadata, { orderId: 2 });
  });

  it('settles the charge failed on checkout.session.async_payment_failed', async () => {
    const w = build(pending());
    const { body, signature } = signed('checkout.session.async_payment_failed', { id: 'cs_1', object: 'checkout.session', metadata: { chargeId: '3' } });

    await w.service.handleStripe(body, signature);

    assert.equal(w.charge().status.toString(), 'failed');
    assert.equal(w.bus.ofType(CHARGE_FAILED).length, 1);
  });

  it('a later successful retry still settles as paid', async () => {
    const w = build(pending());
    const failed = signed('payment_intent.payment_failed', { id: 'pi_1', object: 'payment_intent', metadata: { chargeId: '3' } });
    await w.service.handleStripe(failed.body, failed.signature);

    const completed = signed('checkout.session.completed', { id: 'cs_1', object: 'checkout.session', metadata: { chargeId: '3' } });
    await w.service.handleStripe(completed.body, completed.signature);

    assert.equal(w.charge().status.toString(), 'paid');
    assert.equal(w.bus.ofType(CHARGE_PAID).length, 1);
  });

  it('a payment that completes after a failed attempt records the purchase once', async () => {
    const w = build(pending());
    const failed = signed('payment_intent.payment_failed', { id: 'pi_1', object: 'payment_intent', metadata: { chargeId: '3' } });
    await w.service.handleStripe(failed.body, failed.signature);
    assert.equal(w.purchases.purchases.length, 0);

    const completed = signed('checkout.session.completed', { id: 'cs_1', object: 'checkout.session', metadata: { chargeId: '3' } });
    await w.service.handleStripe(completed.body, completed.signature);
    await w.service.handleStripe(completed.body, completed.signature);

    assert.equal(w.purchases.purchases.length, 1);
  });

  it('a failure after the payment changes nothing', async () => {
    const w = build(pending().withStatus('paid', { paidAt: new Date() }));
    const { body, signature } = signed('payment_intent.payment_failed', { id: 'pi_1', object: 'payment_intent', metadata: { chargeId: '3' } });

    await w.service.handleStripe(body, signature);

    assert.equal(w.charge().status.toString(), 'paid');
    assert.equal(w.bus.published.length, 0);
  });

  it('the same failure delivered twice announces it once', async () => {
    const w = build(pending());
    const { body, signature } = signed('payment_intent.payment_failed', { id: 'pi_1', object: 'payment_intent', metadata: { chargeId: '3' } });

    await w.service.handleStripe(body, signature);
    await w.service.handleStripe(body, signature);

    assert.equal(w.bus.ofType(CHARGE_FAILED).length, 1);
  });

  it('a failed payment intent without our charge id is only logged, not settled', async () => {
    const w = build(pending());
    const { body, signature } = signed('payment_intent.payment_failed', { id: 'pi_1', object: 'payment_intent', metadata: {} });

    await w.service.handleStripe(body, signature);

    assert.equal(w.charge().status.toString(), 'pending');
    assert.equal(w.bus.published.length, 0);
  });

  it('refuses a body with a bad signature', async () => {
    const w = build(pending());
    const { body } = signed('payment_intent.payment_failed', { id: 'pi_1', object: 'payment_intent', metadata: { chargeId: '3' } });
    await assert.rejects(() => w.service.handleStripe(body, 't=1,v1=bad'), /Invalid Stripe signature/);
  });
});

describe('WebhookService.handleStripe: saved cards and one-click charges', () => {
  it('saves the card the checkout paid with before the charge counts as paid', async () => {
    const w = build(pending());
    const { body, signature } = signed('checkout.session.completed', {
      id: 'cs_1', object: 'checkout.session', payment_intent: 'pi_9', metadata: { chargeId: '3' },
    });

    await w.service.handleStripe(body, signature);

    assert.deepEqual(w.remembered, [{ payerId: 8, intent: 'pi_9', paid: false }]);
    assert.equal(w.charge().status.toString(), 'paid');
  });

  it('settles a completed checkout that has no payment intent to read a card from', async () => {
    const w = build(pending());
    const { body, signature } = signed('checkout.session.completed', { id: 'cs_1', object: 'checkout.session', metadata: { chargeId: '3' } });

    await w.service.handleStripe(body, signature);

    assert.deepEqual(w.remembered, []);
    assert.equal(w.charge().status.toString(), 'paid');
  });

  it('settles a one-click charge paid on payment_intent.succeeded', async () => {
    const w = build(makeCharge({ ...pendingFields(), kind: 'off_session' }));
    const { body, signature } = signed('payment_intent.succeeded', { id: 'pi_1', object: 'payment_intent', metadata: { chargeId: '3' } });

    await w.service.handleStripe(body, signature);

    assert.equal(w.charge().status.toString(), 'paid');
    assert.equal(w.bus.ofType(CHARGE_PAID).length, 1);
    assert.deepEqual(w.remembered, []);
    assert.equal(w.purchases.purchases.length, 1);
  });

  it('saves the card before settling a Checkout payment that is reported by payment_intent.succeeded first', async () => {
    const w = build(pending());
    const { body, signature } = signed('payment_intent.succeeded', { id: 'pi_1', object: 'payment_intent', metadata: { chargeId: '3' } });

    await w.service.handleStripe(body, signature);

    assert.deepEqual(w.remembered, [{ payerId: 8, intent: 'pi_1', paid: false }]);
    assert.equal(w.charge().status.toString(), 'paid');
  });

  it('announces the payment once when payment_intent.succeeded and checkout.session.completed both arrive', async () => {
    const w = build(pending());
    const intent = signed('payment_intent.succeeded', { id: 'pi_1', object: 'payment_intent', metadata: { chargeId: '3' } });
    const session = signed('checkout.session.completed', { id: 'cs_1', object: 'checkout.session', payment_intent: 'pi_1', metadata: { chargeId: '3' } });

    await w.service.handleStripe(intent.body, intent.signature);
    await w.service.handleStripe(session.body, session.signature);

    assert.equal(w.bus.ofType(CHARGE_PAID).length, 1);
    assert.equal(w.purchases.purchases.length, 1);
  });

  it('ignores a succeeded payment intent that carries no charge id of ours', async () => {
    const w = build(pending());
    const { body, signature } = signed('payment_intent.succeeded', { id: 'pi_1', object: 'payment_intent', metadata: {} });

    await w.service.handleStripe(body, signature);

    assert.equal(w.charge().status.toString(), 'pending');
    assert.equal(w.bus.published.length, 0);
  });
});

describe('WebhookService.handleStripe: charge.refunded', () => {
  it('hands the PaymentIntent and the cumulative refunded amount to the refund service', async () => {
    const w = build(pending().withStatus('paid', { paidAt: new Date() }));
    const { body, signature } = signed('charge.refunded', { id: 'ch_1', object: 'charge', payment_intent: 'pi_9', amount_refunded: 1999 });

    await w.service.handleStripe(body, signature);

    assert.equal(w.refunds.length, 1);
    assert.equal(w.refunds[0][0], 'pi_9');
    assert.equal(w.refunds[0][1], 1999);
  });

  it('ignores a refunded charge that has no PaymentIntent', async () => {
    const w = build(pending());
    const { body, signature } = signed('charge.refunded', { id: 'ch_1', object: 'charge', payment_intent: null, amount_refunded: 100 });

    await w.service.handleStripe(body, signature);

    assert.equal(w.refunds.length, 0);
  });

  it('stores the PaymentIntent of a completed checkout on the charge settlement', async () => {
    const w = build(pending());
    const { body, signature } = signed('checkout.session.completed', { id: 'cs_1', object: 'checkout.session', metadata: { chargeId: '3' }, payment_intent: 'pi_5' });
    await w.service.handleStripe(body, signature);

    assert.equal(w.charge().paymentReference, 'pi_5');
  });
});
