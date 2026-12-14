import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ChargeQuery } from '../../application/queries/ChargeQuery';
import { makeCharge } from '../fixtures/Charge.generated';

function build(charges: ReturnType<typeof makeCharge>[]) {
  const asked: Array<[string, number]> = [];
  const store = {
    findByContext: async (type: string, id: number) => {
      asked.push([type, id]);
      return charges.filter((c) => c.contextType === type && c.contextId === id);
    },
  };
  return { query: new ChargeQuery(store as never, {} as never, {} as never), asked };
}

const charge = (id: number, status: string, contextId = 12) =>
  makeCharge({ id, contextType: 'order', contextId, status });

describe('ChargeQuery.contextState', () => {
  it('nothing started for a context with no charges', async () => {
    assert.deepEqual(await build([]).query.contextState('order', 12), { started: false, paid: false });
  });

  it('a pending charge means started, not paid', async () => {
    assert.deepEqual(await build([charge(1, 'pending')]).query.contextState('order', 12), { started: true, paid: false });
  });

  it('any paid charge of the context means paid, including after a superseded pending one', async () => {
    const state = await build([charge(1, 'pending'), charge(2, 'failed'), charge(3, 'paid')]).query.contextState('order', 12);
    assert.deepEqual(state, { started: true, paid: true });
  });

  it('failed and canceled charges still count as started', async () => {
    assert.deepEqual(
      await build([charge(1, 'failed'), charge(2, 'canceled')]).query.contextState('order', 12),
      { started: true, paid: false },
    );
  });

  it('only looks at the asked context', async () => {
    const { query, asked } = build([charge(1, 'paid', 99)]);
    assert.deepEqual(await query.contextState('order', 12), { started: false, paid: false });
    assert.deepEqual(asked, [['order', 12]]);
  });
});
