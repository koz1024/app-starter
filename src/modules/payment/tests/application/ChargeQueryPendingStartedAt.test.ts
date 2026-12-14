import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ChargeQuery } from '../../application/queries/ChargeQuery';
import { makeCharge } from '../fixtures/Charge.generated';
import { chargeItem } from '../fixtures/payment';

const CONTEXT = { type: 'order', id: 12 };
const at = (minute: number) => new Date(`2026-01-01T00:0${minute}:00Z`);

function build(pending: ReturnType<typeof makeCharge>[], items: ReturnType<typeof chargeItem>[]) {
  const asked: Array<[string, number]> = [];
  const store = {
    findPendingByContext: async (type: string, id: number) => {
      asked.push([type, id]);
      return pending;
    },
  };
  const itemStore = {
    findByChargeIds: async (ids: number[]) => items.filter((i) => ids.includes(i.chargeId)),
  };
  return { query: new ChargeQuery(store as never, {} as never, itemStore as never), asked };
}

const charge = (id: number, minute: number, priceId = 4) =>
  makeCharge({ id, contextType: 'order', contextId: 12, priceId, status: 'pending', createdAt: at(minute) });

describe('ChargeQuery.findPendingStartedAt', () => {
  it('is null when the context has no pending charge', async () => {
    const { query, asked } = build([], []);

    assert.equal(await query.findPendingStartedAt(CONTEXT, 4), null);
    assert.deepEqual(asked, [['order', 12]]);
  });

  it('is the creation time of the oldest pending charge with an item of that price', async () => {
    const { query } = build(
      [charge(1, 0), charge(2, 3)],
      [chargeItem({ id: 1, chargeId: 1, priceId: 4, position: 0 }), chargeItem({ id: 2, chargeId: 2, priceId: 4, position: 0 })],
    );

    assert.deepEqual(await query.findPendingStartedAt(CONTEXT, 4), at(0));
  });

  it('finds an add-on price in the second item of a charge, not only the main price', async () => {
    const { query } = build(
      [charge(1, 0), charge(2, 3)],
      [
        chargeItem({ id: 1, chargeId: 1, priceId: 4, position: 0 }),
        chargeItem({ id: 2, chargeId: 2, priceId: 4, position: 0 }),
        chargeItem({ id: 3, chargeId: 2, priceId: 5, productId: 8, position: 1 }),
      ],
    );

    assert.deepEqual(await query.findPendingStartedAt(CONTEXT, 5), at(3));
    assert.deepEqual(await query.findPendingStartedAt(CONTEXT, 4), at(0));
  });

  it('is null for a price none of the pending charges holds', async () => {
    const { query } = build([charge(1, 0)], [chargeItem({ id: 1, chargeId: 1, priceId: 4 })]);

    assert.equal(await query.findPendingStartedAt(CONTEXT, 99), null);
  });
});
