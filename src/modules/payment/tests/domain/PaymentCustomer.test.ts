import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PaymentCustomer } from '../../domain/models/PaymentCustomer';
import { makePaymentCustomer } from '../fixtures/PaymentCustomer.generated';

describe('PaymentCustomer', () => {
  it('has one key per provider and payer', () => {
    assert.equal(PaymentCustomer.keyFor(2, 8), '2:8');
    assert.notEqual(PaymentCustomer.keyFor(2, 8), PaymentCustomer.keyFor(8, 2));
  });

  it('has a saved card only once a payment method is kept', () => {
    assert.equal(makePaymentCustomer().hasSavedCard(), false);
    assert.equal(makePaymentCustomer({ paymentMethodReference: 'pm_1' }).hasSavedCard(), true);
  });
});
