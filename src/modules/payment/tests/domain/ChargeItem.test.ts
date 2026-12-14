import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { chargeItem } from '../fixtures/payment';

describe('ChargeItem', () => {
  it('is unrefunded until refundedAt is set', () => {
    assert.equal(chargeItem().refundedAt, null);
    const at = new Date('2026-02-01T00:00:00Z');
    assert.equal(chargeItem({ refundedAt: at }).toJSON().refundedAt, at);
  });
});
