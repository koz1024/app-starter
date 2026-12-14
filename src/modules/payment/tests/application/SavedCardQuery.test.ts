import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SavedCardQuery } from '../../application/queries/SavedCardQuery';
import { makePaymentCustomer } from '../fixtures/PaymentCustomer.generated';
import type { PaymentCustomerStore } from '../../infrastructure/stores/PaymentCustomerStore';
import type { PriceStore } from '../../infrastructure/stores/PriceStore';

function build(customer: ReturnType<typeof makePaymentCustomer> | null, priceFound = true) {
  const lookups: Array<[number, number]> = [];
  const query = new SavedCardQuery(
    { findByKey: async (providerId: number, payerId: number) => { lookups.push([providerId, payerId]); return customer; } } as unknown as PaymentCustomerStore,
    { findById: async (id: number) => (priceFound ? { id, providerId: 2 } : null) } as unknown as PriceStore,
  );
  return { query, lookups };
}

describe('SavedCardQuery.forPrice', () => {
  it('gives the brand and last four digits of the card saved with the price\'s provider', async () => {
    const { query, lookups } = build(makePaymentCustomer({ paymentMethodReference: 'pm_1', cardBrand: 'visa', cardLast4: '4242' }));

    assert.deepEqual(await query.forPrice(8, 4), { brand: 'visa', last4: '4242' });
    assert.deepEqual(lookups, [[2, 8]]);
  });

  it('is null when the payer has no customer, or no saved card', async () => {
    assert.equal(await build(null).query.forPrice(8, 4), null);
    assert.equal(await build(makePaymentCustomer()).query.forPrice(8, 4), null);
  });

  it('is null for a price that no longer exists, and looks nothing up', async () => {
    const { query, lookups } = build(makePaymentCustomer({ paymentMethodReference: 'pm_1', cardBrand: 'visa', cardLast4: '4242' }), false);

    assert.equal(await query.forPrice(8, 4), null);
    assert.deepEqual(lookups, []);
  });
});
