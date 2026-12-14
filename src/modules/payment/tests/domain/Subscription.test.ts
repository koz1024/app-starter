import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { makeSubscription } from '../fixtures/Subscription.generated';

describe('Subscription.grantsAccess', () => {
  for (const status of ['trialing', 'active', 'past_due']) {
    it(`grants access while ${status}`, () => {
      assert.equal(makeSubscription({ status }).grantsAccess(), true);
    });
  }
  for (const status of ['incomplete', 'canceled', 'unpaid', 'incomplete_expired']) {
    it(`grants no access when ${status}`, () => {
      assert.equal(makeSubscription({ status }).grantsAccess(), false);
    });
  }

  it('keeps access when it will cancel at period end', () => {
    assert.equal(makeSubscription({ status: 'active', cancelAtPeriodEnd: true }).grantsAccess(), true);
  });

  it('rejects an unknown status', () => {
    assert.throws(() => makeSubscription({ status: 'paused' }), /Invalid subscription status/);
  });
});
