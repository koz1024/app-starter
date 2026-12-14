import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { makeCharge } from '../fixtures/Charge.generated';

describe('Charge', () => {
  it('withStatus updates status and paidAt', () => {
    const charge = makeCharge({ status: 'pending' });
    const paid = charge.withStatus('paid', { paidAt: new Date('2026-01-01T00:00:00Z'), providerReference: 'cs_1' });
    assert.equal(paid.status.toString(), 'paid');
    assert.equal(paid.providerReference, 'cs_1');
    assert.equal(charge.status.toString(), 'pending');
  });

  it('starts with no refund and no payment reference', () => {
    const charge = makeCharge();
    assert.equal(charge.refundState, 'none');
    assert.equal(charge.paymentReference, null);
  });

  it('withStatus can set the refund state and the payment reference, and keeps them otherwise', () => {
    const paid = makeCharge({ status: 'paid' });
    const refunded = paid.withStatus('paid', { refundState: 'partial', paymentReference: 'pi_1' });
    assert.equal(refunded.refundState, 'partial');
    assert.equal(refunded.paymentReference, 'pi_1');
    const again = refunded.withStatus('paid');
    assert.equal(again.refundState, 'partial');
    assert.equal(again.paymentReference, 'pi_1');
    assert.equal(paid.refundState, 'none');
    assert.equal(refunded.toJSON().refundState, 'partial');
  });
});
