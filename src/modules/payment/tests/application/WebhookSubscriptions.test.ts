import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Stripe from 'stripe';
import { WebhookService } from '../../application/services/WebhookService';
import type { ProviderStore } from '../../infrastructure/stores/ProviderStore';
import { makeCharge } from '../fixtures/Charge.generated';
import { testCredentials } from '../fixtures/credentials';

const SECRET = 'whsec_test_secret';

function build() {
  const calls: [string, ...unknown[]][] = [];
  const charge = makeCharge({ id: 3, amount: '9.00' });
  const providers = {
    findAll: async () => [{
      type: { isStripe: () => true },
      config: { toJSON: () => ({ secretKey: 'sk_test_x', webhookSecret: SECRET }) },
    }],
  } as unknown as ProviderStore;
  const settlement = { settle: async (...args: unknown[]) => { calls.push(['settle', ...args]); return charge; } };
  const subscriptions = {
    start: async (...args: unknown[]) => { calls.push(['start', ...args]); },
    adoptFromWebhook: async (...args: unknown[]) => { calls.push(['adopt', ...args]); },
    sync: async (...args: unknown[]) => { calls.push(['sync', ...args]); },
    recordPaymentFailed: async (...args: unknown[]) => { calls.push(['failed', ...args]); },
  };
  const renewals = { recordInvoicePaid: async (...args: unknown[]) => { calls.push(['renew', ...args]); } };
  const service = new WebhookService(
    providers, {} as never, {} as never, settlement as never, {} as never, {} as never, subscriptions as never, renewals as never, testCredentials(),
  );
  return { calls, service };
}

function signed(type: string, object: Record<string, unknown>) {
  const payload = JSON.stringify({ id: 'evt_1', object: 'event', type, data: { object } });
  const signature = new Stripe('sk_test_x').webhooks.generateTestHeaderString({ payload, secret: SECRET });
  return { body: Buffer.from(payload), signature };
}

describe('WebhookService: subscription events', () => {
  it('settles the charge, then starts the subscription, on a subscription Checkout completing', async () => {
    const w = build();
    const { body, signature } = signed('checkout.session.completed', {
      id: 'cs_1', object: 'checkout.session', metadata: { chargeId: '3' }, subscription: 'sub_1', payment_intent: null,
    });

    await w.service.handleStripe(body, signature);

    assert.deepEqual(w.calls.map((c) => c[0]), ['settle', 'start']);
    assert.deepEqual([w.calls[0][1], w.calls[0][2], w.calls[0][3]], [3, 'paid', 'cs_1']);
    assert.equal(w.calls[1][2], 'sub_1');
  });

  it('hands a created subscription to adoption', async () => {
    const w = build();
    const { body, signature } = signed('customer.subscription.created', {
      id: 'sub_9', object: 'subscription', metadata: { chargeId: '3' },
    });

    await w.service.handleStripe(body, signature);

    assert.deepEqual(w.calls.map((c) => c[0]), ['adopt']);
    assert.equal((w.calls[0][1] as { id: string }).id, 'sub_9');
  });

  it('hands a paid invoice to the renewal service', async () => {
    const w = build();
    const { body, signature } = signed('invoice.paid', {
      id: 'in_2', object: 'invoice', billing_reason: 'subscription_cycle', amount_paid: 900,
      parent: { subscription_details: { subscription: 'sub_1' } }, payments: { data: [{ payment: { payment_intent: 'pi_9' } }] },
    });

    await w.service.handleStripe(body, signature);

    assert.deepEqual(w.calls[0].slice(0, 2), ['renew', {
      id: 'in_2', billingReason: 'subscription_cycle', subscriptionReference: 'sub_1', amountPaidCents: 900, paymentIntent: 'pi_9',
    }]);
  });

  it('records a failed renewal, but not the failure of the first invoice', async () => {
    const w = build();
    const invoice = { id: 'in_3', object: 'invoice', attempt_count: 2, amount_due: 900, currency: 'usd', parent: { subscription_details: { subscription: 'sub_1' } } };

    await w.service.handleStripe(...Object.values(signed('invoice.payment_failed', { ...invoice, billing_reason: 'subscription_create' })) as [Buffer, string]);
    assert.equal(w.calls.length, 0);

    await w.service.handleStripe(...Object.values(signed('invoice.payment_failed', { ...invoice, billing_reason: 'subscription_cycle' })) as [Buffer, string]);
    assert.deepEqual(w.calls[0], ['failed', 'sub_1', { invoiceId: 'in_3', attemptCount: 2, amountCents: 900, currencyCode: 'USD' }]);
  });

  it('syncs the state on customer.subscription.updated, and as canceled on .deleted', async () => {
    const w = build();
    const sub = { id: 'sub_1', object: 'subscription', status: 'active', cancel_at_period_end: true, items: { data: [{ current_period_end: 1738368000 }, { current_period_end: 1740787200 }] } };

    await w.service.handleStripe(...Object.values(signed('customer.subscription.updated', sub)) as [Buffer, string]);
    await w.service.handleStripe(...Object.values(signed('customer.subscription.deleted', { ...sub, status: 'active' })) as [Buffer, string]);

    assert.deepEqual(w.calls[0], ['sync', 'sub_1', { status: 'active', currentPeriodEnd: new Date(1738368000 * 1000), cancelAtPeriodEnd: true }]);
    assert.equal((w.calls[1][2] as { status: string }).status, 'canceled');
  });
});
