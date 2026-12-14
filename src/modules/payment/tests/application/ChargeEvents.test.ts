import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { chargeOutcome } from '../../application/events/ChargeEvents';
import { makeCharge } from '../fixtures/Charge.generated';
import { chargeItem } from '../fixtures/payment';

describe('chargeOutcome', () => {
  const charge = makeCharge({ id: 3, priceId: 4, amount: '24.98', payerId: 8, ownerId: 6 });

  it('carries the items in position order, the main item\'s price and the charge total', () => {
    const outcome = chargeOutcome(charge, [
      chargeItem({ id: 2, chargeId: 3, priceId: 5, productId: 9, amount: '4.99', position: 1 }),
      chargeItem({ id: 1, chargeId: 3, priceId: 4, productId: 7, amount: '19.99', position: 0 }),
    ]);

    assert.deepEqual(outcome.items, [
      { priceId: 4, productId: 7, amount: '19.99' },
      { priceId: 5, productId: 9, amount: '4.99' },
    ]);
    assert.equal(outcome.priceId, 4);
    assert.equal(outcome.amount, '24.98');
  });

  it('does not reorder the caller\'s list', () => {
    const items = [chargeItem({ id: 2, position: 1 }), chargeItem({ id: 1, position: 0 })];
    chargeOutcome(charge, items);
    assert.deepEqual(items.map((i) => i.id), [2, 1]);
  });
});
