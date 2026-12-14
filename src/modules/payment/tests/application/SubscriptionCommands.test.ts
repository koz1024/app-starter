import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BadGatewayException, ConflictException, NotFoundException } from '@nestjs/common';
import { SubscriptionService } from '../../application/services/SubscriptionService';
import { SubscriptionSelfService } from '../../application/services/SubscriptionSelfService';
import { BillingPortalService } from '../../application/services/BillingPortalService';
import type { SubscriptionStore } from '../../infrastructure/stores/SubscriptionStore';
import { SUBSCRIPTION_CANCELED, SUBSCRIPTION_ENDED, type SubscriptionCanceled, type SubscriptionEnded } from '../../application/events/SubscriptionEvents';
import { FakeSubscriptionStore } from '../fixtures/subscriptions';
import { makeSubscription } from '../fixtures/Subscription.generated';
import { RecordingEventBus } from '../../../../shared/events/tests/RecordingEventBus';
import { testCredentials } from '../fixtures/credentials';

const PERIOD_END = new Date('2025-02-01T00:00:00Z');

function build(overrides: Parameters<typeof makeSubscription>[0] = {}) {
  const bus = new RecordingEventBus();
  const subscriptions = new FakeSubscriptionStore();
  subscriptions.subscriptions.push(makeSubscription({
    id: 5, payerId: 8, ownerId: 6, subscriptionReference: 'sub_1', status: 'active', currentPeriodEnd: PERIOD_END, ...overrides,
  }));
  const calls: unknown[][] = [];
  const gateway = {
    updateSubscription: async (...args: unknown[]) => { calls.push(['update', ...args.slice(1)]); },
    cancelSubscription: async (...args: unknown[]) => { calls.push(['cancel', ...args.slice(1)]); },
  };
  const providers = { findById: async () => ({ type: { toString: () => 'Stripe' }, config: { toJSON: () => ({ secretKey: 'sk' }) } }) };
  const chargeService = { findById: async () => ({ contextType: 'order', contextId: 12, metadata: { toJSON: () => ({}) } }) };
  const service = new SubscriptionService(
    subscriptions as unknown as SubscriptionStore, chargeService as never, {} as never, providers as never, {} as never, {} as never, bus, testCredentials(),
  );
  (service as unknown as { stripe: unknown }).stripe = gateway;
  return { bus, subscriptions, calls, service };
}

const rejects = (promise: Promise<unknown>, type: new (...a: never[]) => Error, message: string) =>
  assert.rejects(promise, (error: Error) => error instanceof type && error.message === message);

describe('SubscriptionService.cancel', () => {
  it('at period end: asks the provider, marks the subscription and announces the cancel once', async () => {
    const w = build();

    const saved = await w.service.cancel(5, 'period_end', { payerId: 8 });

    assert.deepEqual(w.calls, [['update', 'sub_1', { cancelAtPeriodEnd: true }]]);
    assert.equal(saved.cancelAtPeriodEnd, true);
    assert.equal(saved.status, 'active');
    assert.notEqual(saved.canceledAt, null);
    const [canceled] = w.bus.ofType<SubscriptionCanceled>(SUBSCRIPTION_CANCELED);
    assert.equal(w.bus.ofType(SUBSCRIPTION_CANCELED).length, 1);
    assert.equal(canceled.payload.atPeriodEnd, true);
    assert.equal(canceled.payload.endsAt?.getTime(), PERIOD_END.getTime());
    assert.equal(w.bus.ofType(SUBSCRIPTION_ENDED).length, 0);
  });

  it('then the webhook that reports the same state publishes nothing more', async () => {
    const w = build();
    await w.service.cancel(5, 'period_end', { payerId: 8 });

    await w.service.sync('sub_1', { status: 'active', currentPeriodEnd: PERIOD_END, cancelAtPeriodEnd: true });

    assert.equal(w.bus.ofType(SUBSCRIPTION_CANCELED).length, 1);
  });

  it('now (owner): cancels at the provider, then announces canceled and ended once each', async () => {
    const w = build();

    const saved = await w.service.cancel(5, 'now', { ownerId: 6 });

    assert.deepEqual(w.calls, [['cancel', 'sub_1']]);
    assert.equal(saved.status, 'canceled');
    assert.notEqual(saved.endedAt, null);
    const [canceled] = w.bus.ofType<SubscriptionCanceled>(SUBSCRIPTION_CANCELED);
    assert.equal(canceled.payload.atPeriodEnd, false);
    assert.equal(w.bus.ofType<SubscriptionEnded>(SUBSCRIPTION_ENDED).length, 1);

    await w.service.sync('sub_1', { status: 'canceled', currentPeriodEnd: PERIOD_END, cancelAtPeriodEnd: false });
    assert.equal(w.bus.ofType(SUBSCRIPTION_CANCELED).length, 1);
    assert.equal(w.bus.ofType(SUBSCRIPTION_ENDED).length, 1);
  });

  it('now after a cancel at period end announces ended but not canceled again', async () => {
    const w = build();
    await w.service.cancel(5, 'period_end', { ownerId: 6 });

    await w.service.cancel(5, 'now', { ownerId: 6 });

    assert.equal(w.bus.ofType(SUBSCRIPTION_CANCELED).length, 1);
    assert.equal(w.bus.ofType(SUBSCRIPTION_ENDED).length, 1);
  });

  it('409 when already set to cancel, and the provider is not called', async () => {
    const w = build({ cancelAtPeriodEnd: true, canceledAt: new Date() });

    await rejects(w.service.cancel(5, 'period_end', { payerId: 8 }), ConflictException, 'This subscription is already set to cancel');
    assert.deepEqual(w.calls, []);
  });

  it('409 when it has already ended, for either mode', async () => {
    const w = build({ status: 'canceled', endedAt: new Date(), cancelAtPeriodEnd: true });

    await rejects(w.service.cancel(5, 'period_end', { payerId: 8 }), ConflictException, 'This subscription has already ended');
    await rejects(w.service.cancel(5, 'now', { ownerId: 6 }), ConflictException, 'This subscription has already ended');
  });

  it("404 for another payer's or another owner's subscription", async () => {
    const w = build();

    await rejects(w.service.cancel(5, 'period_end', { payerId: 9 }), NotFoundException, 'Subscription #5 not found');
    await rejects(w.service.cancel(5, 'now', { ownerId: 7 }), NotFoundException, 'Subscription #5 not found');
    await rejects(w.service.cancel(99, 'now', { ownerId: 6 }), NotFoundException, 'Subscription #99 not found');
    assert.deepEqual(w.calls, []);
  });
});

describe('SubscriptionService provider refusals', () => {
  const refuse = (w: ReturnType<typeof build>) => {
    const boom = async () => { throw new Error('Invalid API Key provided'); };
    (w.service as unknown as { stripe: unknown }).stripe = { updateSubscription: boom, cancelSubscription: boom };
  };

  it('a refused cancel (either mode) is a 502 "Stripe refused the cancellation" without provider text, changes nothing and announces nothing', async () => {
    for (const when of ['period_end', 'now'] as const) {
      const w = build();
      refuse(w);
      await rejects(w.service.cancel(5, when, { payerId: 8 }), BadGatewayException, 'Stripe refused the cancellation');
      assert.equal(w.subscriptions.subscriptions[0].cancelAtPeriodEnd, false);
      assert.equal(w.subscriptions.subscriptions[0].canceledAt, null);
      assert.equal(w.bus.ofType(SUBSCRIPTION_CANCELED).length, 0);
    }
  });

  it('a refused resume is a 502 and keeps the cancel mark', async () => {
    const w = build({ cancelAtPeriodEnd: true, canceledAt: new Date() });
    refuse(w);
    await rejects(w.service.resume(5, { payerId: 8 }), BadGatewayException, 'Stripe refused the resume');
    assert.equal(w.subscriptions.subscriptions[0].cancelAtPeriodEnd, true);
  });
});

describe('SubscriptionService.resume', () => {
  it('clears the cancel mark at the provider and here, with no event', async () => {
    const w = build({ cancelAtPeriodEnd: true, canceledAt: new Date() });

    const saved = await w.service.resume(5, { payerId: 8 });

    assert.deepEqual(w.calls, [['update', 'sub_1', { cancelAtPeriodEnd: false }]]);
    assert.equal(saved.cancelAtPeriodEnd, false);
    assert.equal(saved.canceledAt, null);
    assert.equal(w.bus.published.length, 0);
  });

  it("409 when it isn't set to cancel, or has ended", async () => {
    await rejects(build().service.resume(5, { payerId: 8 }), ConflictException, "This subscription can't be resumed");
    const ended = build({ cancelAtPeriodEnd: true, status: 'canceled', endedAt: new Date() });
    await rejects(ended.service.resume(5, { payerId: 8 }), ConflictException, "This subscription can't be resumed");
    assert.deepEqual(ended.calls, []);
  });

  it("404 for another payer's subscription", async () => {
    const w = build({ cancelAtPeriodEnd: true });
    await rejects(w.service.resume(5, { payerId: 9 }), NotFoundException, 'Subscription #5 not found');
  });

  it('a cancel after a resume announces the cancel again', async () => {
    const w = build();
    await w.service.cancel(5, 'period_end', { payerId: 8 });
    await w.service.resume(5, { payerId: 8 });
    await w.service.cancel(5, 'period_end', { payerId: 8 });
    assert.equal(w.bus.ofType(SUBSCRIPTION_CANCELED).length, 2);
  });
});

describe('SubscriptionSelfService', () => {
  it('cancels only at period end, scoped to the payer', async () => {
    const seen: unknown[][] = [];
    const service = {
      cancel: async (...args: unknown[]) => { seen.push(['cancel', ...args]); },
      resume: async (...args: unknown[]) => { seen.push(['resume', ...args]); },
    };
    const self = new SubscriptionSelfService(service as never);

    await self.cancelAtPeriodEnd(5, 8);
    await self.resume(5, 8);

    assert.deepEqual(seen, [['cancel', 5, 'period_end', { payerId: 8 }], ['resume', 5, { payerId: 8 }]]);
  });
});

describe('BillingPortalService.urlFor', () => {
  const providers = { findById: async () => ({ type: { toString: () => 'Stripe' }, config: { toJSON: () => ({ secretKey: 'sk' }) } }) };

  it('is null for a payer with no customer, and asks no provider', async () => {
    let asked = false;
    const service = new BillingPortalService({ findLatestForOwner: async () => null } as never, {
      findById: async () => { asked = true; throw new Error('unexpected'); },
    } as never, testCredentials());
    assert.equal(await service.urlFor(8, 6, 'https://x/purchases'), null);
    assert.equal(asked, false);
  });

  it("opens a portal session for the payer's latest customer, returning to the given url", async () => {
    const lookups: unknown[] = [];
    const customers = {
      findLatestForOwner: async (payerId: number, ownerId: number) => {
        lookups.push([payerId, ownerId]);
        return { providerId: 2, customerReference: 'cus_9' };
      },
    };
    const service = new BillingPortalService(customers as never, providers as never, testCredentials());
    const sessions: unknown[] = [];
    (service as unknown as { stripe: unknown }).stripe = {
      createPortalSession: async (config: unknown, input: unknown) => { sessions.push([config, input]); return 'https://portal/x'; },
    };

    const url = await service.urlFor(8, 6, 'https://x/purchases');

    assert.equal(url, 'https://portal/x');
    assert.deepEqual(lookups, [[8, 6]]);
    assert.deepEqual(sessions, [[{ secretKey: 'sk' }, { customerReference: 'cus_9', returnUrl: 'https://x/purchases' }]]);
  });
});

describe('BillingPortalService provider refusal', () => {
  it('a refused portal session is a 502 "Stripe refused the billing portal" without provider text', async () => {
    const customers = { findLatestForOwner: async () => ({ providerId: 2, customerReference: 'cus_9' }) };
    const providers = { findById: async () => ({ type: { toString: () => 'Stripe' }, config: { toJSON: () => ({ secretKey: 'sk' }) } }) };
    const service = new BillingPortalService(customers as never, providers as never, testCredentials());
    (service as unknown as { stripe: unknown }).stripe = { createPortalSession: async () => { throw new Error('Invalid API Key provided'); } };
    await rejects(service.urlFor(8, 6, 'https://x/purchases'), BadGatewayException, 'Stripe refused the billing portal');
  });
});
