import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { makeChargeRefund as makeRefund } from '../fixtures/ChargeRefund.generated';

describe('ChargeRefund', () => {
  it('keeps the amount as money and an item-less (amount-only) refund as null', () => {
    const refund = makeRefund({ amount: '12.50', chargeItemId: null, source: 'stripe' });
    assert.equal(refund.amount.toCents(), 1250);
    assert.equal(refund.chargeItemId, null);
  });

  it('rejects an amount that is not money', () => {
    assert.throws(() => makeRefund({ amount: 'ten' }), /Invalid money amount/);
  });

  it('serialises every field', () => {
    const refund = makeRefund({ id: 7, chargeId: 3, chargeItemId: 9, amount: '2.00', status: 'succeeded', providerReference: 're_1' });
    assert.deepEqual(refund.toJSON(), {
      id: 7,
      chargeId: 3,
      chargeItemId: 9,
      amount: '2.00',
      source: 'panel',
      status: 'succeeded',
      providerReference: 're_1',
      ownerId: refund.ownerId,
      createdAt: refund.createdAt,
      updatedAt: refund.updatedAt,
    });
  });
});
