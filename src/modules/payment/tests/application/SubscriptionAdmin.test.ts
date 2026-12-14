import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { SubscriptionAdminService } from '../../application/services/SubscriptionAdminService';
import { ChargeService } from '../../application/services/ChargeService';
import type { ChargeStore } from '../../infrastructure/stores/ChargeStore';
import type { ChargeItemStore } from '../../infrastructure/stores/ChargeItemStore';
import type { SubscriptionStore } from '../../infrastructure/stores/SubscriptionStore';
import { makeCharge } from '../fixtures/Charge.generated';
import { makeSubscription } from '../fixtures/Subscription.generated';
import { FakeSubscriptionStore } from '../fixtures/subscriptions';
import { FakeChargeItemStore, FakeChargeStore, product } from '../fixtures/payment';

const OWNER = 6;

function build() {
  const subscriptions = new FakeSubscriptionStore();
  const charges = new FakeChargeStore();
  const service = new SubscriptionAdminService(
    subscriptions as unknown as SubscriptionStore,
    new ChargeService(charges as unknown as ChargeStore, new FakeChargeItemStore() as unknown as ChargeItemStore),
    { findByIds: async (ids: number[]) => [product({ id: 7, name: 'Pro plan' })].filter((p) => ids.includes(p.id)) } as never,
    { summaries: async (f: { ids?: number[] }) => [{ id: 8, email: 'ann@example.com' }].filter((p) => !f.ids || f.ids.includes(p.id)) } as never,
  );
  return { service, subscriptions, charges };
}

const sub = (id: number, overrides: Parameters<typeof makeSubscription>[0] = {}) =>
  makeSubscription({ id, payerId: 8, productId: 7, ownerId: OWNER, createdAt: new Date(Date.UTC(2024, 0, id)), ...overrides });

describe('SubscriptionAdminService.list', () => {
  it('lists newest first with the email and product name, filtered by status', async () => {
    const { service, subscriptions } = build();
    subscriptions.subscriptions.push(sub(1, { status: 'active' }), sub(2, { status: 'canceled' }), sub(3, { status: 'active' }));

    const all = await service.list({}, OWNER);
    assert.deepEqual(all.rows.map((r) => r.id), [3, 2, 1]);
    assert.equal(all.rows[0].email, 'ann@example.com');
    assert.equal(all.rows[0].productName, 'Pro plan');

    const active = await service.list({ status: 'active' }, OWNER);
    assert.deepEqual(active.rows.map((r) => r.id), [3, 1]);
    assert.equal(active.total, 2);
  });

  it('shows only the owner\'s subscriptions', async () => {
    const { service, subscriptions } = build();
    subscriptions.subscriptions.push(sub(1), sub(2, { ownerId: 99 }));

    assert.deepEqual((await service.list({}, OWNER)).rows.map((r) => r.id), [1]);
  });

  it('rejects an unknown status', async () => {
    const { service } = build();
    await assert.rejects(service.list({ status: 'bogus' }, OWNER), BadRequestException);
  });
});

describe('SubscriptionAdminService.detail', () => {
  it('links the first charge, lists the renewal charges and offers both cancels on a live subscription', async () => {
    const { service, subscriptions, charges } = build();
    subscriptions.subscriptions.push(sub(1, { firstChargeId: 4 }));
    charges.charges.push(
      makeCharge({ id: 10, kind: 'renewal', subscriptionId: 1, ownerId: OWNER }),
      makeCharge({ id: 11, kind: 'checkout', subscriptionId: 1, ownerId: OWNER }),
    );

    const detail = await service.detail(1, OWNER);

    assert.equal(detail.firstChargeId, 4);
    assert.deepEqual(detail.renewals.map((r) => r.id), [10]);
    assert.equal(detail.canCancelAtPeriodEnd, true);
    assert.equal(detail.canCancelNow, true);
  });

  it('offers no cancel once ended, and no period-end cancel once it is set', async () => {
    const { service, subscriptions } = build();
    subscriptions.subscriptions.push(
      sub(1, { cancelAtPeriodEnd: true }),
      sub(2, { status: 'canceled', endedAt: new Date() }),
    );

    const set = await service.detail(1, OWNER);
    assert.equal(set.canCancelAtPeriodEnd, false);
    assert.equal(set.canCancelNow, true);
    const ended = await service.detail(2, OWNER);
    assert.equal(ended.canCancelNow, false);
  });

  it('is a 404 for another owner\'s subscription', async () => {
    const { service, subscriptions } = build();
    subscriptions.subscriptions.push(sub(1, { ownerId: 99 }));

    await assert.rejects(service.detail(1, OWNER), NotFoundException);
  });
});
